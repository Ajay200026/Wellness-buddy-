const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sip', {
  // dashboard + panel
  getState: () => ipcRenderer.invoke('state'),
  logWater: (ml) => ipcRenderer.invoke('log-water', ml),
  undoWater: () => ipcRenderer.invoke('undo-water'),
  saveSettings: (s) => ipcRenderer.invoke('save-settings', s),
  pause: (m) => ipcRenderer.invoke('pause', m),
  resume: () => ipcRenderer.invoke('resume'),
  preview: (type) => ipcRenderer.invoke('preview', type),
  openDashboard: (tab) => ipcRenderer.send('open-dashboard', tab),
  hidePanel: () => ipcRenderer.send('panel:hide'),
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  onTab: (cb) => ipcRenderer.on('tab', (_e, t) => cb(t)),
  exportCSV: () => ipcRenderer.invoke('export-csv'),
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  // buddy
  onShow: (cb) => ipcRenderer.on('buddy:show', (_e, p) => cb(p)),
  onIdle: (cb) => ipcRenderer.on('buddy:idle', (_e, p) => cb(p)),
  onSay: (cb) => ipcRenderer.on('buddy:say', (_e, p) => cb(p)),
  onGesture: (cb) => ipcRenderer.on('buddy:gesture', (_e, g) => cb(g)),
  loadModel: () => ipcRenderer.invoke('model:load'),
  onStatus: (cb) => ipcRenderer.on('buddy:status', (_e, p) => cb(p)),
  done: (type, ml) => ipcRenderer.send('buddy:done', { type, ml }),
  snooze: (type) => ipcRenderer.send('buddy:snooze', { type }),
  skip: (type) => ipcRenderer.send('buddy:skip', { type }),
  setHit: (hit) => ipcRenderer.send('buddy:hit', hit),
  dragStart: () => ipcRenderer.send('buddy:drag-start'),
  dragEnd: () => ipcRenderer.send('buddy:drag-end'),
  clickBuddy: () => ipcRenderer.send('buddy:click'),
});
