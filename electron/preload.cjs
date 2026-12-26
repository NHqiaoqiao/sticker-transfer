const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stickerAPI', {
  getInfo: () => ipcRenderer.invoke('app:info'),
  pickFiles: () => ipcRenderer.invoke('dialog:pickFiles'),
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  copyStickers: (files) => ipcRenderer.invoke('clipboard:writeStickers', files),
  fetchImage: (url) => ipcRenderer.invoke('image:fetchUrl', url),
  setAlwaysOnTop: (pinned) => ipcRenderer.invoke('window:setAlwaysOnTop', pinned),
});
