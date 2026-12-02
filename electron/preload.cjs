const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('plotline', {
  openFile: () => ipcRenderer.invoke('file:open'),
  saveFile: (path, content, saveAs) => ipcRenderer.invoke('file:save', { path, content, saveAs }),
  savePng: (dataUrl) => ipcRenderer.invoke('file:savePng', { dataUrl }),
  setTitle: (t) => ipcRenderer.send('title', t),
  onMenu: (cb) => ipcRenderer.on('menu', (_e, cmd) => cb(cmd)),
  onOpenFile: (cb) => ipcRenderer.on('open-file', (_e, f) => cb(f)),
});
