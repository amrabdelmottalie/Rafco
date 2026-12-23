const { contextBridge, ipcRenderer } = require('electron');

// Only the program's own page gets the bridge, not the windows that show a file.
// docxToPdf is left out on purpose: it needs Word for Windows. Without it the screens
// leave the quotation PDF to the office PC, as they do for the web version.
if (process.isMainFrame && location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('desktop', {
    getConfig: () => ipcRenderer.invoke('config:get'),
    setConfig: (cfg) => ipcRenderer.invoke('config:set', cfg),
    version: () => ipcRenderer.invoke('app:version'),
    shellVersion: () => ipcRenderer.invoke('app:shellVersion'),
    print: () => ipcRenderer.invoke('app:print'),
    pdf: (name) => ipcRenderer.invoke('app:pdf', name),
    pdfBytes: () => ipcRenderer.invoke('app:pdfBytes'),
    capturePage: () => ipcRenderer.invoke('app:capture'),
    checkUpdate: () => ipcRenderer.invoke('update:check'),
    applyUpdate: () => ipcRenderer.invoke('update:apply'),
    onUpdateReady: (cb) => ipcRenderer.on('update:ready', (e, info) => cb(info)),
    onNeedsInstaller: (cb) => ipcRenderer.on('update:installer', (e, info) => cb(info))
  });
}
