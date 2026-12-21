const { contextBridge, ipcRenderer, webFrame } = require('electron');
contextBridge.exposeInMainWorld('orpheus', {
  scan: () => ipcRenderer.invoke('library:scan'),
  addFolder: () => ipcRenderer.invoke('folder:add'),
  save: (state) => ipcRenderer.invoke('state:save', state),
  lyrics: (file) => ipcRenderer.invoke('lyrics:get', file),
  setLyrics: (file, text) => ipcRenderer.invoke('lyrics:set', file, text),
  details: (file) => ipcRenderer.invoke('song:details', file),
  tagsRead: (file) => ipcRenderer.invoke('tags:read', file),
  tagsWrite: (file, tags) => ipcRenderer.invoke('tags:write', file, tags),
  playerPlaying: (v) => ipcRenderer.send('player:playing', v),
  setZoom: (z) => webFrame.setZoomFactor(z),
  // widget
  widgetOpen: () => ipcRenderer.invoke('widget:open'),
  widgetClose: () => ipcRenderer.invoke('widget:close'),
  widgetIsOpen: () => ipcRenderer.invoke('widget:isopen'),
  widgetPrefs: () => ipcRenderer.invoke('widget:prefs:get'),
  setWidgetPrefs: (p) => ipcRenderer.invoke('widget:prefs:set', p),
  widgetState: (patch) => ipcRenderer.send('widget:state', patch),
  widgetTime: (t) => ipcRenderer.send('widget:time', t),
  onWidgetCmd: (cb) => ipcRenderer.on('widget:cmd', (_e, name, value) => cb(name, value)),
  onWidgetVisibility: (cb) => ipcRenderer.on('widget:visibility', (_e, open) => cb(open)),
});
