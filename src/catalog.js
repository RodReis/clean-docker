'use strict';
const fsp = require('fs').promises;
const path = require('path');
const S = require('./sys');
const { HOME, LOCAL, ROAMING, TEMP, SYSDRIVE } = S;

const TEMP_PROTECTED = new Set(['claude', 'opencode']);
const TEMP_MAX_AGE_MS = 2 * 24 * 3600 * 1000;

const unavailable = (note) => ({ size: 0, available: false, note });
const MIN_SIZE = 1024;
const sized = (size, detail) => ({
  size,
  available: size >= MIN_SIZE,
  note: size >= MIN_SIZE ? null : 'Vazio',
  detail,
});

// ---------- Windows: pastas ----------

async function listEntries(dir, keep) {
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch {
    return [];
  }
  const full = names.map((n) => path.join(dir, n));
  if (!keep) return full;
  const flags = await Promise.all(full.map((p) => keep(p).catch(() => false)));
  return full.filter((_, i) => flags[i]);
}

function dirItem(meta, resolvePaths, keep) {
  const entriesOf = async (ctx) => {
    const dirs = await resolvePaths(ctx);
    const lists = await Promise.all(dirs.map((d) => listEntries(d, keep)));
    return { dirs, entries: lists.flat() };
  };
  return {
    ...meta,
    async scan(ctx) {
      const dirs = await resolvePaths(ctx);
      // Uma linha por pasta, para o usuário ver exatamente o que foi verificado.
      const rows = await Promise.all(
        dirs.map(async (dir) => {
          const label = S.short(dir);
          if (!(await S.exists(dir))) return { path: label, state: 'missing', size: 0, total: 0 };
          const all = await listEntries(dir);
          const flags = keep ? await Promise.all(all.map((p) => keep(p).catch(() => false))) : all.map(() => true);
          const sizes = await Promise.all(all.map((e) => S.sizeOf(e)));
          let size = 0;
          let total = 0;
          sizes.forEach((s, i) => {
            total += s;
            if (flags[i]) size += s;
          });
          return { path: label, state: 'ok', size, total };
        })
      );
      if (rows.every((r) => r.state === 'missing')) return unavailable('Não encontrado nesta máquina');
      const result = sized(rows.reduce((a, r) => a + r.size, 0));
      if (dirs.length > 1 || keep) result.breakdown = rows;
      else result.detail = rows[0].path;
      return result;
    },
    async clean(ctx, log) {
      const { entries } = await entriesOf(ctx);
      let failed = 0;
      for (const e of entries) failed += await S.rmTree(e);
      if (failed) log(`${failed} item(ns) em uso foram ignorados`);
      return failed
        ? { ok: true, level: 'warn', message: `${failed} arquivo(s) em uso foram ignorados. Feche os programas e tente de novo.` }
        : { ok: true, message: null };
    },
  };
}

const olderThanTwoDays = async (p) => {
  const name = path.basename(p);
  if (TEMP_PROTECTED.has(name.toLowerCase())) return false;
  const st = await fsp.lstat(p);
  if (st.isSymbolicLink()) return false;
  return Date.now() - st.mtimeMs > TEMP_MAX_AGE_MS;
};

const npmCacheDir = (ctx) =>
  ctx.memo('npmCache', async () => {
    const r = await S.run('cmd.exe', ['/d', '/c', 'npm', 'config', 'get', 'cache']);
    const dir = r.stdout.trim();
    return r.code === 0 && dir && !dir.includes('undefined') ? dir : path.join(LOCAL, 'npm-cache');
  });

const uvCacheDir = (ctx) =>
  ctx.memo('uvCache', async () => {
    const r = await S.run('uv', ['cache', 'dir']);
    const dir = r.stdout.trim();
    if (r.code === 0 && dir) return dir;
    return process.env.UV_CACHE_DIR || path.join(LOCAL, 'uv', 'cache');
  });

// Processos que usam o uv ou rodam de dentro do cache (ex.: servidores MCP iniciados com uvx).
async function processesUsing(dir) {
  const r = await S.ps(
    `$d='${S.psq(dir)}\\';` +
      `$n=@(Get-CimInstance Win32_Process|Where-Object{$_.Name -match '^(uv|uvx)\\.exe$' -or ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($d,[StringComparison]::OrdinalIgnoreCase))}|ForEach-Object{$_.Name});` +
      `ConvertTo-Json -Compress -InputObject $n`
  );
  try {
    const list = JSON.parse(r.stdout.trim() || '[]');
    return Array.isArray(list) ? list : [list];
  } catch {
    return [];
  }
}

function describeBusy(names) {
  const clean = names.map((n) => n.replace(/\.exe$/i, ''));
  const apps = [...new Set(clean.filter((n) => !/^(uv|uvx|python|pythonw)$/i.test(n)))];
  const who = apps.length ? ` (${apps.slice(0, 3).join(', ')}${apps.length > 3 ? '…' : ''})` : '';
  return `O cache do uv está em uso por ${names.length} processo${names.length > 1 ? 's' : ''}${who}. ` +
    'Feche o que usa uv, como servidores MCP iniciados com uvx, e verifique de novo.';
}

const playwrightDir = () => {
  const env = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return env && env !== '0' ? env : path.join(LOCAL, 'ms-playwright');
};
const puppeteerDir = () => process.env.PUPPETEER_CACHE_DIR || path.join(HOME, '.cache', 'puppeteer');
const VSCODE_FLAVORS = ['Code', 'Code - Insiders', 'VSCodium'];

const windowsItems = [
  (() => {
    const base = dirItem(
      {
        id: 'win-uv', group: 'windows', risk: 'safe', action: 'Limpar',
        title: 'Cache do uv', where: '%LOCALAPPDATA%\\uv\\cache',
        description: 'Pacotes Python baixados pelo uv. São baixados de novo quando necessário.',
      },
      async (ctx) => [await uvCacheDir(ctx)]
    );
    return {
      ...base,
      async clean(ctx, log) {
        const busy = await processesUsing(await uvCacheDir(ctx));
        if (busy.length) return { ok: false, level: 'warn', message: describeBusy(busy) };
        const r = await S.run('uv', ['cache', 'clean'], { env: { UV_LOCK_TIMEOUT: '10' }, onLine: log });
        if (r.code === -1) return base.clean(ctx, log);
        if (r.code === 0) return { ok: true, message: null };
        const err = r.stderr.trim();
        if (/in-use|lock/i.test(err)) {
          return { ok: false, level: 'warn', message: 'Outro processo do uv está usando o cache. Feche-o e verifique de novo.' };
        }
        return { ok: false, message: err.split('\n')[0] || 'uv falhou' };
      },
    };
  })(),
  dirItem(
    {
      id: 'win-browsers', group: 'windows', risk: 'safe', action: 'Limpar',
      title: 'Playwright e Puppeteer', where: '%LOCALAPPDATA%\\ms-playwright  ·  ~\\.cache\\puppeteer',
      description: 'Navegadores (Chromium, Firefox, WebKit) baixados para automação. Reinstale com npx playwright install.',
    },
    async () => [playwrightDir(), puppeteerDir()]
  ),
  dirItem(
    {
      id: 'win-npm', group: 'windows', risk: 'safe', action: 'Limpar',
      title: 'Cache do npm', where: '%LOCALAPPDATA%\\npm-cache\\_cacache',
      description: 'Pacotes em cache (_cacache). O _npx é preservado.',
    },
    async (ctx) => [path.join(await npmCacheDir(ctx), '_cacache')]
  ),
  dirItem(
    {
      id: 'win-vscode', group: 'windows', risk: 'safe', action: 'Limpar',
      title: 'VS Code: Crashpad e VSIX em cache', where: '%APPDATA%\\Code',
      description: 'Relatórios de falha e instaladores de extensões já baixados. Feche o VS Code para limpar tudo.',
    },
    async () =>
      VSCODE_FLAVORS.flatMap((f) => [path.join(ROAMING, f, 'Crashpad'), path.join(ROAMING, f, 'CachedExtensionVSIXs')])
  ),
  dirItem(
    {
      id: 'win-temp', group: 'windows', risk: 'safe', action: 'Limpar',
      title: 'Temporários do Windows', where: '%TEMP%  ·  %WINDIR%\\Temp',
      description: 'Arquivos das pastas Temp com mais de 2 dias. Itens de hoje e as pastas claude e opencode são preservados.',
    },
    async () => {
      const winTemp = path.join(process.env.SystemRoot || 'C:\\Windows', 'Temp');
      return winTemp.toLowerCase() === TEMP.toLowerCase() ? [TEMP] : [TEMP, winTemp];
    },
    olderThanTwoDays
  ),
  dirItem(
    {
      id: 'win-ai-tmp', group: 'windows', risk: 'safe', action: 'Limpar',
      title: 'Temporários de CLIs de IA', where: '~\\.gemini  ·  ~\\.codex  ·  ~\\.claude',
      description: 'tmp e cache de .gemini, .codex e .claude.',
    },
    async () => [
      path.join(HOME, '.gemini', 'tmp'),
      path.join(HOME, '.codex', 'tmp'),
      path.join(HOME, '.codex', 'cache'),
      path.join(HOME, '.claude', 'tmp'),
      path.join(HOME, '.claude', 'cache'),
    ]
  ),
];

// ---------- WSL ----------

const WSL_ENV = `
export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
CACHE="\${XDG_CACHE_HOME:-$HOME/.cache}"
`;

const WSL_GUARD = `${WSL_ENV}
set -uo pipefail
cd "$HOME" || exit 1
if pgrep -x 'cargo|rustc|podman|buildah|uv|npm' >/dev/null; then
    echo "Há processos em execução (cargo, rustc, podman, buildah, uv ou npm). Nada foi apagado." >&2
    exit 1
fi
`;

// Procura diretórios target do Cargo pela assinatura do CACHEDIR.TAG (gerado pelo próprio Cargo),
// sem depender de nomes de projeto. Ignora node_modules, .git, toolchains e o cache do uv.
const CARGO_TARGETS = `
cargo_targets() {
    {
        find "$HOME" -maxdepth 5 \\( -name node_modules -o -name .git -o -name .rustup -o -name .cargo \\
            -o -path "$CACHE/uv" \\) -prune -o -type f -name CACHEDIR.TAG -print 2>/dev/null |
        while IFS= read -r tag; do
            grep -q 8a477f597d28d172789f06886806bc55 "$tag" 2>/dev/null && dirname "$tag"
        done
        for d in "$CACHE"/*-target "$HOME"/*-target; do
            [ -d "$d/debug" ] || [ -d "$d/release" ] && echo "$d"
        done
    } | sort -u | while IFS= read -r d; do
        case "$(basename "$d")" in target|*-target) echo "$d" ;; esac
    done
}
`;

const WSL_SCAN = `${WSL_ENV}
sz() { if [ -e "$1" ]; then du -sb -- "$1" 2>/dev/null | cut -f1; else echo 0; fi; }
${CARGO_TARGETS}
cargo_sum=0
while IFS= read -r d; do cargo_sum=$(( cargo_sum + $(sz "$d") )); done < <(cargo_targets)
echo "uv=$(sz "$CACHE/uv")"
echo "browsers=$(( $(sz "$CACHE/ms-playwright") + $(sz "$CACHE/puppeteer") ))"
echo "npm=$(sz "$HOME/.npm/_cacache")"
echo "cargo=$cargo_sum"
if command -v podman >/dev/null 2>&1; then
    echo "podman=$(podman system df --format json 2>/dev/null | tr -d '\\n')"
else
    echo "podman=missing"
fi
`;

const wslScan = (ctx) =>
  ctx.memo('wslScan', async () => {
    if (!ctx.distro) return { error: 'WSL não instalado ou sem nenhuma distribuição' };
    const r = await S.wsl(ctx.distro, WSL_SCAN);
    if (r.code !== 0 && !r.stdout.includes('uv=')) {
      return { error: r.stderr.trim().split('\n')[0] || 'Não foi possível acessar o WSL' };
    }
    const map = {};
    for (const line of r.stdout.split('\n')) {
      const i = line.indexOf('=');
      if (i > 0) map[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    return map;
  });

function wslItem(meta, key, where, script) {
  return {
    ...meta,
    group: 'wsl',
    where,
    risk: meta.risk || 'safe',
    action: meta.action || 'Limpar',
    async scan(ctx) {
      const m = await wslScan(ctx);
      if (m.error) return unavailable(m.error);
      return sized(Number(m[key]) || 0, where);
    },
    async clean(ctx, log) {
      const r = await S.wsl(ctx.distro, WSL_GUARD + script, { onLine: log });
      if (r.code === 0) return { ok: true, message: null };
      const lines = r.stderr.trim().split('\n').filter(Boolean);
      const blocked = /Há processos em execução|Há venvs/.test(r.stderr);
      return { ok: false, level: blocked ? 'warn' : 'error', message: (blocked ? lines[0] : lines.pop()) || 'Falhou' };
    },
  };
}

const wslItems = [
  {
    ...wslItem(
      {
        id: 'wsl-podman', action: 'Remover',
        title: 'Imagens do Podman',
        description: 'Imagens sem container associado e containers de build (buildah) esquecidos. Containers reais são mantidos.',
      },
      'podman', '~/.local/share/containers',
      `podman ps -a --external --format '{{.ID}} {{.Status}}' 2>/dev/null |
    awk 'tolower($2) == "storage" { print $1 }' |
    xargs -r podman rm -f
podman image prune --all --force
`
    ),
    async scan(ctx) {
      const m = await wslScan(ctx);
      if (m.error) return unavailable(m.error);
      if (!m.podman || m.podman === 'missing') return unavailable('Podman não instalado nesta distro');
      try {
        const images = JSON.parse(m.podman).find((x) => x.Type === 'Images');
        return sized(Number(images?.RawReclaimable) || 0, 'podman image prune --all');
      } catch {
        return unavailable('Não foi possível ler o Podman');
      }
    },
  },
  wslItem(
    {
      id: 'wsl-uv',
      title: 'Cache do uv',
      description: 'Pacotes Python em cache. Aborta se algum venv apontar para dentro dele.',
    },
    'uv', '~/.cache/uv',
    `links=$(find "$CACHE" "$HOME/.local/share/uv" -path "$CACHE/uv" -prune -o \\
    -type l -lname "$CACHE/uv/*" -print 2>/dev/null | head -5)
if [ -n "$links" ]; then
    echo "Há venvs apontando para o cache do uv; abortado para não quebrá-los:" >&2
    echo "$links" >&2
    exit 1
fi
rm -rf -- "$CACHE/uv"
`
  ),
  wslItem(
    {
      id: 'wsl-browsers',
      title: 'Playwright e Puppeteer',
      description: 'Navegadores de automação baixados no WSL.',
    },
    'browsers', '~/.cache/ms-playwright  ·  ~/.cache/puppeteer',
    `rm -rf -- "$CACHE/ms-playwright" "$CACHE/puppeteer"\n`
  ),
  wslItem(
    {
      id: 'wsl-npm',
      title: 'Cache do npm',
      description: 'Pacotes em cache (_cacache). O _npx é preservado.',
    },
    'npm', '~/.npm/_cacache',
    `rm -rf -- "$HOME/.npm/_cacache"\n`
  ),
  wslItem(
    {
      id: 'wsl-cargo',
      title: 'Pastas target do Cargo',
      description: 'Artefatos de compilação Rust de qualquer projeto na sua pasta pessoal (até 5 níveis). Só apaga pastas reconhecidas como target do Cargo.',
    },
    'cargo', '~/**/target  ·  ~/.cache/*-target',
    `${CARGO_TARGETS}
while IFS= read -r d; do
    du -sh "$d"
    rm -rf -- "$d"
done < <(cargo_targets)
`
  ),
];

// ---------- Docker ----------

// Usa o docker do PATH; se não achar, tenta o local padrão do Docker Desktop.
let dockerExe = null;
async function docker(args, opt) {
  if (dockerExe) return S.run(dockerExe, args, opt);
  let r = await S.run('docker', args, opt);
  if (r.code !== -1) {
    dockerExe = 'docker';
    return r;
  }
  const candidates = [
    path.join(LOCAL, 'Programs', 'DockerDesktop', 'resources', 'bin', 'docker.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Docker', 'Docker', 'resources', 'bin', 'docker.exe'),
  ];
  for (const alt of candidates) {
    if (await S.exists(alt)) {
      dockerExe = alt;
      return S.run(alt, args, opt);
    }
  }
  return r;
}

const DOCKER_DOWN = 'Docker não está em execução. Abra o Docker Desktop e atualize.';
const DOCKER_MISSING = 'Docker não está instalado nesta máquina';

const dockerDf = (ctx) =>
  ctx.memo('dockerDf', async () => {
    const r = await docker(['system', 'df', '--format', 'json']);
    if (r.code === -1) return { note: DOCKER_MISSING };
    if (r.code !== 0) return { note: DOCKER_DOWN };
    const map = {};
    for (const line of r.stdout.split('\n')) {
      try {
        const o = JSON.parse(line);
        map[o.Type] = o;
      } catch {}
    }
    return { map };
  });

function dockerItem(meta, type, args) {
  return {
    ...meta,
    group: 'docker',
    where: 'Docker Desktop (docker system df)',
    action: meta.action || 'Limpar',
    async scan(ctx) {
      const df = await dockerDf(ctx);
      if (!df.map) return unavailable(df.note);
      const size = S.parseHuman(String(df.map[type]?.Reclaimable || '').split('(')[0]);
      return sized(size, `docker ${args.slice(0, 2).join(' ')}`);
    },
    async clean(ctx, log) {
      const r = await docker(args, { onLine: log });
      return { ok: r.code === 0, message: r.code === 0 ? null : r.stderr.trim().split('\n').pop() };
    },
  };
}

const dockerItems = [
  dockerItem(
    {
      id: 'docker-cache', risk: 'safe',
      title: 'Cache de build',
      description: 'Camadas intermediárias do docker build. Os próximos builds ficam mais lentos uma vez.',
    },
    'Build Cache', ['builder', 'prune', '--force']
  ),
  {
    ...dockerItem(
      {
        id: 'docker-images', risk: 'safe',
        title: 'Imagens órfãs (dangling)',
        description: 'Imagens sem tag e sem uso. Imagens com nome são mantidas.',
      },
      'Images', ['image', 'prune', '--force']
    ),
    async scan(ctx) {
      const df = await dockerDf(ctx);
      if (!df.map) return unavailable(df.note);
      const r = await docker(['image', 'ls', '--filter', 'dangling=true', '--format', '{{.Size}}']);
      const size = r.stdout.split('\n').reduce((a, l) => a + S.parseHuman(l), 0);
      return sized(size, 'docker image prune');
    },
  },
  dockerItem(
    {
      id: 'docker-containers', risk: 'warn',
      title: 'Containers parados',
      description: 'Remove todos os containers que não estão rodando, junto com o que gravaram dentro deles.',
    },
    'Containers', ['container', 'prune', '--force']
  ),
  dockerItem(
    {
      id: 'docker-volumes', risk: 'danger', action: 'Apagar',
      title: 'Volumes sem uso',
      description: 'Apaga todos os volumes que nenhum container usa agora. Bancos de dados e dados salvos nesses volumes são perdidos.',
    },
    'Local Volumes', ['volume', 'prune', '--all', '--force']
  ),
];

// ---------- Sistema e discos ----------

const sysFiles = (ctx) =>
  ctx.memo('sysFiles', async () => {
    const r = await S.ps(
      `$d=$env:SystemDrive;$r=[ordered]@{};` +
        `foreach($n in 'hiberfil.sys','pagefile.sys'){$i=Get-Item -LiteralPath "$d\\$n" -Force -ErrorAction SilentlyContinue;$r[$n]=if($i){$i.Length}else{0}};` +
        `if(-not $r['pagefile.sys']){$u=Get-CimInstance Win32_PageFileUsage -ErrorAction SilentlyContinue|Where-Object{$_.Name -like "$d*"}|Select-Object -First 1;if($u){$r['pagefile.sys']=[int64]$u.AllocatedBaseSize*1MB}};` +
        `$pf=(Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management').PagingFiles;` +
        `$r['pagingConfigured']=[bool]($pf|Where-Object{$_});$r|ConvertTo-Json -Compress`
    );
    try {
      return JSON.parse(r.stdout.trim());
    } catch {
      return null;
    }
  });

const vhdxPaths = (ctx) =>
  ctx.memo('vhdx', async () => {
    const r = await S.ps(
      `Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss|ForEach-Object{Get-ItemProperty $_.PSPath}|` +
        `Select-Object DistributionName,BasePath|ConvertTo-Json -Compress`
    );
    let list = [];
    try {
      const j = JSON.parse(r.stdout.trim());
      list = Array.isArray(j) ? j : [j];
    } catch {}
    const base = (d) => String(d.BasePath || '').replace(/^\\\\\?\\/, '');
    const found = new Map();
    const add = async (label, file) => {
      const key = file.toLowerCase();
      if (found.has(key)) return;
      try {
        found.set(key, { label, file, size: (await fsp.stat(file)).size });
      } catch {}
    };

    // Distro escolhida: o .vhdx fica no BasePath registrado pelo próprio WSL.
    const mine = list.find((d) => d.DistributionName === ctx.distro);
    if (mine) for (const f of await findVhdx(base(mine), 1)) await add(ctx.distro, f);

    // Docker Desktop: pasta padrão e, se o usuário mudou o local, a vizinhança das distros docker-desktop*.
    const roots = new Set([path.join(LOCAL, 'Docker', 'wsl')]);
    for (const d of list.filter((x) => /^docker-desktop/i.test(x.DistributionName || ''))) {
      const dir = base(d);
      if (!dir) continue;
      roots.add(dir);
      const parent = path.dirname(dir);
      if (/docker/i.test(parent)) roots.add(parent);
    }
    for (const root of roots) for (const f of await findVhdx(root, 2)) await add('Docker', f);

    return [...found.values()];
  });

async function findVhdx(root, depth) {
  let entries;
  try {
    entries = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    const p = path.join(root, e.name);
    if (e.isFile() && /\.vhdx$/i.test(e.name)) out.push(p);
    else if (e.isDirectory() && depth > 0) out.push(...(await findVhdx(p, depth - 1)));
  }
  return out;
}

const systemItems = [
  {
    id: 'sys-hiberfil', group: 'system', risk: 'warn', action: 'Desativar', admin: true, where: `${SYSDRIVE}\\hiberfil.sys`,
    title: 'hiberfil.sys (hibernação)',
    description: 'Desativa a hibernação e apaga o arquivo. Também desliga a Inicialização Rápida. Pede permissão de administrador.',
    async scan(ctx) {
      const f = await sysFiles(ctx);
      if (!f) return unavailable('Não foi possível ler o sistema');
      const size = f['hiberfil.sys'] || 0;
      return size > 0 ? sized(size, `${SYSDRIVE}\\hiberfil.sys`) : unavailable('Hibernação já está desativada');
    },
    async clean() {
      const r = await S.elevated(`try { powercfg /h off } catch { 'CLEANER_FAIL' }`);
      if (r.cancelled) return { ok: false, level: 'warn', message: 'A permissão de administrador foi negada. Nada foi alterado.' };
      return { ok: r.ok, message: r.ok ? null : r.output };
    },
  },
  {
    id: 'sys-pagefile', group: 'system', risk: 'danger', action: 'Remover', admin: true, reboot: true, where: `${SYSDRIVE}\\pagefile.sys`,
    title: 'pagefile.sys (memória virtual)',
    description:
      'Remove o arquivo de paginação. Sem ele o Windows pode travar ou fechar programas quando faltar RAM. Só vale a pena com muita memória. Exige reiniciar. Reverta em Configurações > Memória virtual.',
    async scan(ctx) {
      const f = await sysFiles(ctx);
      if (!f) return unavailable('Não foi possível ler o sistema');
      const size = f['pagefile.sys'] || 0;
      if (!size) return unavailable('Sem arquivo de paginação');
      if (!f.pagingConfigured) return { size, available: false, note: 'Será removido ao reiniciar', detail: `${SYSDRIVE}\\pagefile.sys` };
      return sized(size, `${SYSDRIVE}\\pagefile.sys`);
    },
    async clean(ctx, log) {
      const r = await S.elevated(
        `try {\r\n` +
          `$cs = Get-CimInstance Win32_ComputerSystem\r\n` +
          `if ($cs.AutomaticManagedPagefile) { Set-CimInstance -InputObject $cs -Property @{AutomaticManagedPagefile=$false} }\r\n` +
          `reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" /v PagingFiles /t REG_MULTI_SZ /d "" /f\r\n` +
          `} catch { $_ | Out-String; 'CLEANER_FAIL' }`
      );
      if (r.cancelled) return { ok: false, level: 'warn', message: 'A permissão de administrador foi negada. Nada foi alterado.' };
      if (r.ok) log('Reinicie o Windows para o arquivo ser removido.');
      return { ok: r.ok, level: r.ok ? 'warn' : 'error', message: r.ok ? 'Reinicie o Windows para concluir a remoção.' : r.output };
    },
  },
  {
    id: 'sys-compact', group: 'system', risk: 'warn', action: 'Compactar', admin: true, final: true,
    where: 'discos virtuais .vhdx do WSL e do Docker',
    title: 'Compactar discos virtuais (VHDX)',
    description:
      'Roda fstrim, fecha o Docker Desktop e o WSL e compacta os .vhdx. É aqui que o espaço volta para o disco do sistema. Pede permissão de administrador.',
    async scan(ctx) {
      const disks = await vhdxPaths(ctx);
      if (!disks.length) return unavailable('Nenhum disco virtual encontrado');
      const size = disks.reduce((a, d) => a + d.size, 0);
      const byLabel = new Map();
      for (const d of disks) byLabel.set(d.label, (byLabel.get(d.label) || 0) + d.size);
      const detail = [...byLabel].map(([label, bytes]) => `${label} ${S.fmt(bytes)}`).join('  ·  ');
      return { size, available: true, note: null, detail };
    },
    async clean(ctx, log) {
      const disks = await vhdxPaths(ctx);
      if (!disks.length) return { ok: false, message: 'Nenhum disco virtual encontrado' };
      if (ctx.distro) {
        log('Liberando blocos não usados (fstrim)…');
        await S.wsl(ctx.distro, 'fstrim -v /', { root: true, onLine: log });
      }
      log('Parando o Docker Desktop…');
      await docker(['desktop', 'stop'], { onLine: log });
      log('Desligando o WSL…');
      await S.run('wsl.exe', ['--shutdown']);
      await S.sleep(8000);
      log('Compactando discos (aguarde a janela de permissão)…');
      const lines = disks
        .flatMap((d) => [`select vdisk file="${d.file}"`, 'attach vdisk readonly', 'compact vdisk', 'detach vdisk'])
        .map((l) => `'${l.replace(/'/g, "''")}'`)
        .join(',');
      const r = await S.elevated(
        `try {\r\n$f = Join-Path $env:TEMP 'limpador-diskpart.txt'\r\n` +
          `Set-Content -LiteralPath $f -Value @(${lines}) -Encoding OEM\r\n` +
          `diskpart /s $f\r\nRemove-Item -LiteralPath $f -Force\r\n} catch { $_ | Out-String; 'CLEANER_FAIL' }`
      );
      if (r.cancelled) return { ok: false, level: 'warn', message: 'A permissão de administrador foi negada. Nada foi alterado.' };
      r.output.split(/\r?\n/).filter((l) => l.trim() && !/por cento|percent/i.test(l)).forEach(log);
      return { ok: r.ok, level: r.ok ? 'info' : 'error', message: r.ok ? 'Discos compactados. Docker e WSL ficaram desligados; abra-os quando precisar.' : r.output };
    },
  },
];

const catalog = [...windowsItems, ...wslItems, ...dockerItems, ...systemItems];

const GROUPS = [
  { id: 'windows', title: 'Windows' },
  { id: 'wsl', title: 'WSL' },
  { id: 'docker', title: 'Docker' },
  { id: 'system', title: 'Sistema e discos' },
];

async function listDistros() {
  const r = await S.run('wsl.exe', ['-l', '-q']);
  // Sem WSL ou sem distros, o wsl.exe sai com erro e/ou imprime uma mensagem de ajuda, não nomes.
  if (r.code !== 0) return [];
  return r.stdout
    .split(/\r?\n/)
    .map((s) => s.replace(/\u0000/g, '').trim())
    .filter((s) => /^\S+$/.test(s) && !/^docker-desktop/i.test(s));
}

module.exports = { catalog, GROUPS, listDistros };
