const { contextBridge, ipcRenderer } = require('electron')

// Expose a minimal, safe API to the renderer (contextIsolated).
// The renderer uses these only when running inside Electron; in the
// browser (dev server) `window.electronAPI` is simply undefined.
contextBridge.exposeInMainWorld('electronAPI', {
  platform: 'electron',

  // Tell the main process the renderer is mounted and ready to receive files.
  notifyReady: () => ipcRenderer.send('app:ready'),
  getStartupFlags: () => ipcRenderer.invoke('app:getStartupFlags'),
  minimizeWindow: () => ipcRenderer.send('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.send('window:toggleMaximize'),
  closeWindow: () => ipcRenderer.send('window:close'),
  onCloseRequested: (callback) => {
    const listener = () => callback()
    ipcRenderer.on('app:close-requested', listener)
    return () => ipcRenderer.removeListener('app:close-requested', listener)
  },
  cancelClose: () => ipcRenderer.send('app:cancel-close'),
  confirmClose: () => ipcRenderer.send('app:confirm-close'),

  // Subscribe to OS "open with" / file-association events.
  onFileOpen: (callback) => {
    const listener = (_event, file) => callback(file)
    ipcRenderer.on('file:opened', listener)
    return () => ipcRenderer.removeListener('file:opened', listener)
  },

  // Native open-file dialog → returns { path, content } | null
  openFileDialog: () => ipcRenderer.invoke('dialog:openFile'),
  openBackupDialog: () => ipcRenderer.invoke('dialog:openBackup'),
  openRecentFile: (filePath) => ipcRenderer.invoke('file:openRecent', filePath),
  openImageDialog: (markdownFilePath) => ipcRenderer.invoke('dialog:openImage', markdownFilePath),

  // Save content to a known path → { success, path?, error? }
  saveFile: (filePath, content) => ipcRenderer.invoke('file:save', filePath, content),

  // Native save-as dialog (writes file) → { path } | null
  saveFileAs: (defaultName, content) => ipcRenderer.invoke('dialog:saveAs', defaultName, content),

  // Render a standalone HTML document to PDF after choosing one destination.
  exportPDF: (defaultName, html) => ipcRenderer.invoke('dialog:exportPDF', defaultName, html),
  exportPNG: (defaultName, html) => ipcRenderer.invoke('dialog:exportPNG', defaultName, html),
  openFolderDialog: () => ipcRenderer.invoke('dialog:openFolder'),
  readWorkspaceTree: (rootPath) => ipcRenderer.invoke('workspace:readTree', rootPath),
  createWorkspaceFile: (dirPath, fileName) => ipcRenderer.invoke('workspace:createFile', dirPath, fileName),
  deleteWorkspaceFile: (targetPath) => ipcRenderer.invoke('workspace:deleteFile', targetPath),
  watchFile: (filePath) => ipcRenderer.send('file:watch', filePath),
  unwatchFile: (filePath) => ipcRenderer.send('file:unwatch', filePath),
  onExternalFileChange: (callback) => {
    const listener = (_event, file) => callback(file)
    ipcRenderer.on('file:external-changed', listener)
    return () => ipcRenderer.removeListener('file:external-changed', listener)
  },
  saveRecoveryDrafts: (drafts) => ipcRenderer.invoke('recovery:save', drafts),
  loadRecoveryDrafts: () => ipcRenderer.invoke('recovery:load'),
  clearRecoveryDrafts: () => ipcRenderer.invoke('recovery:clear'),
  detachTab: (tab, screenPoint) => ipcRenderer.invoke('tab:detach', tab, screenPoint),
  onDetachedTab: (callback) => {
    const listener = (_event, tab) => callback(tab)
    ipcRenderer.on('tab:detached', listener)
    return () => ipcRenderer.removeListener('tab:detached', listener)
  },
  configureUpdates: (enabled, language) => ipcRenderer.send('updates:configure', enabled, language),
  checkForUpdates: (language) => ipcRenderer.invoke('updates:check', language),
  installUpdate: () => ipcRenderer.send('updates:install'),
  onUpdateStatus: (callback) => {
    const listener = (_event, status) => callback(status)
    ipcRenderer.on('updates:status', listener)
    return () => ipcRenderer.removeListener('updates:status', listener)
  },
})
