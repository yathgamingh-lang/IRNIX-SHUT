const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('irnixNative', {
  platform: 'windows',
  request: (path, data, method = 'POST') => ipcRenderer.invoke('irnix:request', { path, data, method }),
  secureGet: () => ipcRenderer.invoke('irnix:secure-get'),
  secureSet: (value) => ipcRenderer.invoke('irnix:secure-set', value),
  openExternal: (url) => ipcRenderer.invoke('irnix:open-external', url)
});