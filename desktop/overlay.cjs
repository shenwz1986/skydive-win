const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('overlay', {
  listen: (callback) => ipcRenderer.on('mark', (_, action) => callback(action)),
})
