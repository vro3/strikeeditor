const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('strike', {
  detectVolumes: () => ipcRenderer.invoke('strike:detectVolumes'),
  chooseFolderDialog: () => ipcRenderer.invoke('strike:chooseFolderDialog'),
  scanWorkspace: (rootPath) => ipcRenderer.invoke('strike:scanWorkspace', rootPath),
  writeWorkspace: (rootPath, files, volumeUuid) =>
    ipcRenderer.invoke('strike:writeWorkspace', { rootPath, files, volumeUuid }),
  openFileDialog: (filters) => ipcRenderer.invoke('strike:openFileDialog', filters),
  saveFileDialog: (bytes, defaultName, ext) =>
    ipcRenderer.invoke('strike:saveFileDialog', { bytes, defaultName, ext }),
  ejectVolume: (volumePath, volumeUuid) =>
    ipcRenderer.invoke('strike:ejectVolume', { volumePath, volumeUuid }),
});
