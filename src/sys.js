'use strict';
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const HOME = os.homedir();
const LOCAL = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
const ROAMING = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
const TEMP = os.tmpdir();
const SYSDRIVE = process.env.SystemDrive || 'C:';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function decode(buf) {
  if (!buf.length) return '';
  // wsl.exe fala UTF-16LE; o resto sai em UTF-8.
  const text = buf.includes(0) ? buf.toString('utf16le') : buf.toString('utf8');
  return text.replace(/^\uFEFF/, '');
}

function run(file, args, { env, onLine, shell = false, input } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(file, args, { windowsHide: true, shell, env: { ...process.env, ...env } });
    } catch (e) {
      return resolve({ code: -1, stdout: '', stderr: e.message });
    }
    const out = [];
    const err = [];
    const feed = (chunks) => {
      let carry = '';
      return (d) => {
        chunks.push(d);
        if (!onLine) return;
        carry += decode(d);
        const lines = carry.split(/\r?\n/);
        carry = lines.pop();
        lines.filter((l) => l.trim()).forEach(onLine);
      };
    };
    child.stdout.on('data', feed(out));
    child.stderr.on('data', feed(err));
    child.on('error', (e) => resolve({ code: -1, stdout: '', stderr: e.message }));
    child.on('close', (code) =>
      resolve({ code, stdout: decode(Buffer.concat(out)), stderr: decode(Buffer.concat(err)) })
    );
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

const PS_PRELUDE = '[Console]::OutputEncoding=[Text.Encoding]::UTF8;$ProgressPreference="SilentlyContinue";';
const ps = (script, opt) =>
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_PRELUDE + script], opt);

const tmpFile = (ext) =>
  path.join(TEMP, `limpador-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${ext}`);

// O script vai por stdin para um arquivo dentro do próprio WSL. Assim não dependemos de
// caminhos do Windows (espaços, acentos e apóstrofos no nome do usuário quebram o wsl.exe).
async function wsl(distro, script, { root = false, onLine } = {}) {
  const remote = `/tmp/limpador-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.sh`;
  const put = await run('wsl.exe', ['-d', distro, '--', 'sh', '-c', `cat>${remote}`], {
    input: script.replace(/\r\n/g, '\n'),
  });
  if (put.code !== 0) {
    return { code: -1, stdout: '', stderr: put.stderr.trim() || put.stdout.trim() || 'WSL indisponível' };
  }
  try {
    return await run('wsl.exe', ['-d', distro, ...(root ? ['-u', 'root'] : []), '--', 'bash', '-l', remote], { onLine });
  } finally {
    await run('wsl.exe', ['-d', distro, '--', 'rm', '-f', remote]);
  }
}

const psq = (s) => String(s).replace(/'/g, "''");

async function elevated(body) {
  const script = tmpFile('.ps1');
  const log = script.replace(/\.ps1$/, '.log');
  await fsp.writeFile(
    script,
    `\uFEFF$ErrorActionPreference='Continue'\r\n& {\r\n${body}\r\n} *>&1 | Out-File -LiteralPath '${psq(log)}' -Encoding utf8\r\n`,
    'utf8'
  );
  const launcher =
    `try { Start-Process -FilePath powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ErrorAction Stop ` +
    `-ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','"${psq(script)}"' } ` +
    `catch { [Console]::Error.WriteLine($_.Exception.Message); exit 3 }`;
  const r = await ps(launcher);
  let output = '';
  try {
    output = decode(await fsp.readFile(log));
  } catch {}
  fsp.rm(script, { force: true }).catch(() => {});
  fsp.rm(log, { force: true }).catch(() => {});
  if (r.code === 3) return { ok: false, cancelled: true, output: r.stderr.trim() };
  return { ok: !output.includes('CLEANER_FAIL'), cancelled: false, output: output.trim() };
}

function limiter(n) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= n || !queue.length) return;
    active++;
    const { fn, res, rej } = queue.shift();
    fn().then(res, rej).finally(() => {
      active--;
      next();
    });
  };
  return (fn) =>
    new Promise((res, rej) => {
      queue.push({ fn, res, rej });
      next();
    });
}
const io = limiter(48);

async function exists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

async function sizeOf(p) {
  let st;
  try {
    st = await io(() => fsp.lstat(p));
  } catch {
    return 0;
  }
  if (st.isSymbolicLink()) return 0;
  if (!st.isDirectory()) return st.size;
  let entries;
  try {
    entries = await io(() => fsp.readdir(p));
  } catch {
    return 0;
  }
  const sizes = await Promise.all(entries.map((e) => sizeOf(path.join(p, e))));
  return sizes.reduce((a, b) => a + b, 0);
}

// Apaga o que der; devolve quantos itens não puderam ser removidos (em uso/sem permissão).
async function rmTree(p) {
  try {
    await fsp.rm(p, { recursive: true, force: true, maxRetries: 1, retryDelay: 100 });
    return 0;
  } catch {}
  let st;
  try {
    st = await fsp.lstat(p);
  } catch {
    return 0;
  }
  if (!st.isDirectory() || st.isSymbolicLink()) return 1;
  let entries;
  try {
    entries = await fsp.readdir(p);
  } catch {
    return 1;
  }
  let failed = 0;
  for (const e of entries) failed += await rmTree(path.join(p, e));
  try {
    await fsp.rmdir(p);
  } catch {
    failed++;
  }
  return failed;
}

function fmt(bytes) {
  if (!bytes || bytes < 1) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const v = bytes / 1024 ** i;
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

function parseHuman(s) {
  const m = /([\d.,]+)\s*([kKMGTP]?i?B)/.exec(s || '');
  if (!m) return 0;
  const n = parseFloat(m[1].replace(',', '.'));
  const u = m[2].toUpperCase();
  const pow = { B: 0, KB: 1, KIB: 1, MB: 2, MIB: 2, GB: 3, GIB: 3, TB: 4, TIB: 4 }[u] ?? 0;
  return n * (u.endsWith('IB') ? 1024 : 1000) ** pow;
}

const short = (p) => (p.startsWith(HOME) ? '~' + p.slice(HOME.length) : p);

module.exports = {
  HOME, LOCAL, ROAMING, TEMP, SYSDRIVE,
  sleep, run, ps, wsl, elevated, tmpFile, psq,
  exists, sizeOf, rmTree, fmt, parseHuman, short,
};
