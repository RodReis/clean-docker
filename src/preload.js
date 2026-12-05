'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('api', {
  meta: () => ipcRenderer.invoke('meta'),
  scan: (distro) => ipcRenderer.invoke('scan', distro),
  run: (ids, distro) => ipcRenderer.invoke('run', { ids, distro }),
  onItem: on('item'),
  onScanProgress: on('scan-progress'),
  onItemState: on('item-state'),
  onItemDone: on('item-done'),
  onLog: on('log'),
  onDisk: on('disk'),
  onRunFinished: on('run-finished'),
});
