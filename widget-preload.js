const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('widget', {
  onState: (cb) => ipcRenderer.on('widget:state', (_e, patch) => cb(patch)),
  onTime: (cb) => ipcRenderer.on('widget:time', (_e, t) => cb(t)),
  cmd: (name, value) => ipcRenderer.send('widget:cmd', name, value),
  close: () => ipcRenderer.invoke('widget:close'),
  minimize: () => ipcRenderer.invoke('widget:minimize'),
  openMain: () => ipcRenderer.invoke('main:show'),
  prefs: () => ipcRenderer.invoke('widget:prefs:get'),
  setPrefs: (p) => ipcRenderer.invoke('widget:prefs:set', p),
});
