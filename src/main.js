'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { catalog, GROUPS, listDistros } = require('./catalog');
const { SYSDRIVE } = require('./sys');

let win = null;
let busy = false;
let sizes = {};

const send = (channel, data) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
};

function newCtx(distro) {
  const cache = new Map();
  return {
    distro,
    memo(key, fn) {
      if (!cache.has(key)) cache.set(key, Promise.resolve().then(fn));
      return cache.get(key);
    },
  };
}

function diskInfo() {
  try {
    const s = fs.statfsSync(SYSDRIVE + '\\');
    return { drive: SYSDRIVE, free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
}

async function scanOne(item, ctx) {
  try {
    const r = await item.scan(ctx);
    sizes[item.id] = r.size || 0;
    return r;
  } catch (e) {
    return { size: 0, available: false, note: `Erro ao medir: ${e.message}` };
  }
}

ipcMain.handle('meta', async () => {
  const distros = await listDistros();
  return {
    distros,
    distro: distros.includes('Ubuntu') ? 'Ubuntu' : distros[0] || null,
    groups: GROUPS,
    items: catalog.map(({ id, group, title, description, risk, action, admin, reboot, final, where }) => ({
      id, group, title, description, risk, action, where, admin: !!admin, reboot: !!reboot, final: !!final,
    })),
    disk: diskInfo(),
  };
});

ipcMain.handle('scan', async (_e, distro) => {
  if (busy) return false;
  sizes = {};
  const ctx = newCtx(distro);
  send('disk', diskInfo());

  // Poucas medições por vez: o progresso fica legível e o disco não é massacrado.
  const total = catalog.length;
  const queue = [...catalog];
  let done = 0;
  send('scan-progress', { phase: 'begin', total, done });
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      send('scan-progress', { phase: 'start', id: item.id, total, done });
      const result = await scanOne(item, ctx);
      done++;
      send('item', { id: item.id, result });
      send('scan-progress', { phase: 'done', id: item.id, total, done });
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return true;
});

ipcMain.handle('run', async (_e, { ids, distro }) => {
  if (busy) return false;
  busy = true;
  const diskBefore = diskInfo();
  let totalFreed = 0;
  let count = 0;
  let failed = 0;
  try {
    for (const item of catalog.filter((i) => ids.includes(i.id))) {
      count++;
      const before = sizes[item.id] || 0;
      const log = (line) => send('log', { id: item.id, title: item.title, line });
      send('item-state', { id: item.id, state: 'running' });
      log('Iniciando…');
      let res;
      try {
        res = await item.clean(newCtx(distro), log);
      } catch (e) {
        res = { ok: false, message: e.message };
      }
      const result = await scanOne(item, newCtx(distro));
      const freed = res.ok ? Math.max(0, before - (result.size || 0)) : 0;
      totalFreed += freed;
      if (!res.ok) failed++;
      log(res.ok ? `Concluído${res.message ? ': ' + res.message : ''}` : `Falhou: ${res.message || 'erro desconhecido'}`);
      const level = res.level || (res.ok ? 'success' : 'error');
      send('item-done', { id: item.id, ok: res.ok, level, message: res.message, freed, result });
      send('disk', diskInfo());
    }
  } finally {
    busy = false;
  }
  send('run-finished', { totalFreed, count, failed, diskBefore, diskAfter: diskInfo() });
  return true;
});

function createWindow() {
  win = new BrowserWindow({
    width: 1080,
    height: 780,
    minWidth: 820,
    minHeight: 560,
    backgroundColor: '#F1F5F9',
    title: 'Limpador WSL & Docker',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#FFFFFF', symbolColor: '#0F172A', height: 63 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
