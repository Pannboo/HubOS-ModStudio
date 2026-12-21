const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studioDesktop', {
  status: () => ipcRenderer.invoke('studio:status'),
  choose: () => ipcRenderer.invoke('studio:choose'),
  start: packages => ipcRenderer.invoke('studio:start', packages),
  stop: () => ipcRenderer.invoke('studio:stop'),
  onStatus: callback => ipcRenderer.on('studio:changed', (_, state) => callback(state)),
});
