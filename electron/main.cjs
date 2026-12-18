const { app, BrowserWindow, ipcMain, dialog, Menu, Notification, shell } = require('electron')
const path = require('path')
const fs = require('fs')
const fsp = fs.promises
const { autoUpdater } = require('electron-updater')

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)
const ALLOWED_DOC_EXT = /\.(md|markdown|mdx|txt)$/i
let mainWindow = null
let pendingFile = null
const readyWindows = new WeakSet()
const closeStates = new WeakMap()
const initialTabs = new Map()
let updatePromptedVersion = null
let updateCheckRunning = false
let manualUpdateCheck = false
let updateCheckTimer = null
let currentLanguage = 'zh-CN'
let latestUpdateVersion = null
const fileWatchers = new Map()
const recentSelfSaves = new Map()
const WORKSPACE_SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.nuxt', '.workbuddy'])

function markSelfSave(filePath) {
  if (typeof filePath === 'string') recentSelfSaves.set(filePath.toLowerCase(), Date.now())
}

function unwatchFile(filePath) {
  if (typeof filePath !== 'string') return
  const key = filePath.toLowerCase()
  const entry = fileWatchers.get(key)
  if (!entry) return
  if (entry.timer) clearTimeout(entry.timer)
  try { entry.watcher.close() } catch {}
  fileWatchers.delete(key)
}

function watchFile(filePath) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || !ALLOWED_DOC_EXT.test(filePath)) return
  const key = filePath.toLowerCase()
  if (fileWatchers.has(key)) return
  try {
    const entry = { watcher: null, timer: null }
    entry.watcher = fs.watch(filePath, () => {
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = setTimeout(async () => {
        const lastSave = recentSelfSaves.get(key) || 0
        if (Date.now() - lastSave < 1500) return
        const updated = await readMdFileAsync(filePath)
        if (!updated) return
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) win.webContents.send('file:external-changed', updated)
        }
      }, 300)
    })
    entry.watcher.on('error', () => unwatchFile(filePath))
    fileWatchers.set(key, entry)
  } catch {
    // File may not exist or OS watcher limit reached; ignore safely.
  }
}

async function scanWorkspaceTree(dirPath, depth = 0) {
  if (depth > 5) return []
  let entries
  try {
    entries = await fsp.readdir(dirPath, { withFileTypes: true })
  } catch {
    return []
  }
  const dirs = []
  const files = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || WORKSPACE_SKIP_DIRS.has(entry.name) || /^release/i.test(entry.name)) continue
    const fullPath = path.join(dirPath, entry.name)
    if (entry.isDirectory()) {
      const children = await scanWorkspaceTree(fullPath, depth + 1)
      dirs.push({ name: entry.name, path: fullPath, kind: 'directory', children })
    } else if (entry.isFile() && ALLOWED_DOC_EXT.test(entry.name)) {
      files.push({ name: entry.name, path: fullPath, kind: 'file' })
    }
  }
  dirs.sort((a, b) => a.name.localeCompare(b.name))
  files.sort((a, b) => a.name.localeCompare(b.name))
  return [...dirs, ...files]
}

const recoveryFilePath = () => path.join(app.getPath('userData'), 'recovery.json')

function broadcastUpdateStatus(status) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue
    win.webContents.send('updates:status', status)
    if (status.state === 'downloading') {
      const ratio = typeof status.percent === 'number' ? Math.max(0.02, Math.min(1, status.percent / 100)) : 2
      win.setProgressBar(ratio)
    } else {
      win.setProgressBar(-1)
    }
  }
}

function quitAndInstallUpdate() {
  // Allow every window to close so the custom close guard cannot stall restart.
  BrowserWindow.getAllWindows().forEach((win) => closeStates.set(win, { allow: true, pending: false }))
  autoUpdater.quitAndInstall(false, true)
}

// Ensure only one instance runs; additional "open with" requests are
// forwarded to the existing window (Windows / Linux).
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

function createWindow(initialTab = null) {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: 'MarkDesk',
    icon: process.platform === 'darwin'
      ? path.join(__dirname, '..', 'build', 'icon.icns')
      : process.platform === 'linux'
        ? path.join(__dirname, '..', 'build', 'icon.png')
        : path.join(__dirname, '..', 'build', 'icon.ico'),
    frame: false,
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (isDev) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  mainWindow = win
  closeStates.set(win, { allow: false, pending: false })
  if (initialTab) initialTabs.set(win.webContents.id, initialTab)

  win.on('focus', () => { mainWindow = win })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = BrowserWindow.getAllWindows()[0] || null
  })

  // Keep OS close, Alt+F4, and the custom close button on the same safe path.
  win.on('close', (event) => {
    const state = closeStates.get(win) || { allow: false, pending: false }
    if (state.allow) return
    event.preventDefault()
    if (!state.pending) {
      state.pending = true
      closeStates.set(win, state)
      win.webContents.send('app:close-requested')
    }
  })
  return win
}

function readMdFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8')
    return { path: filePath, content }
  } catch (err) {
    console.error('Failed to read file:', filePath, err)
    return null
  }
}

async function readMdFileAsync(filePath) {
  try {
    const content = await fsp.readFile(filePath, 'utf-8')
    return { path: filePath, content }
  } catch (err) {
    console.error('Failed to read file:', filePath, err)
    return null
  }
}

async function copyImageToAssets(imagePath, markdownFilePath) {
  const docDir = path.dirname(markdownFilePath)
  const assetsDir = path.join(docDir, 'assets')
  await fsp.mkdir(assetsDir, { recursive: true })
  const ext = path.extname(imagePath).toLowerCase()
  const rawBase = path.basename(imagePath, path.extname(imagePath))
  const safeBase = rawBase.replace(/[^\w\u4e00-\u9fa5.-]+/g, '-').replace(/^-+|-+$/g, '') || 'image'
  let candidate = `${safeBase}${ext}`
  let counter = 1
  while (true) {
    const targetPath = path.join(assetsDir, candidate)
    try {
      await fsp.access(targetPath)
      candidate = `${safeBase}-${counter++}${ext}`
    } catch {
      await fsp.copyFile(imagePath, targetPath)
      return { path: targetPath, markdownPath: `./assets/${candidate}` }
    }
  }
}

// A .md file passed as a command-line argument (Windows "Open with").
function fileFromArgv(argv) {
  const args = Array.isArray(argv) ? argv.slice(1) : []
  const fileArg = args.find((a) => {
    if (typeof a !== 'string' || a.startsWith('-')) return false
    const cleaned = a.replace(/^"|"$/g, '')
    return ALLOWED_DOC_EXT.test(cleaned)
  })
  if (!fileArg) return null
  const resolved = path.resolve(fileArg.replace(/^"|"$/g, ''))
  if (!fs.existsSync(resolved)) return null
  return readMdFile(resolved)
}

// Send a file to the renderer if ready, otherwise queue it.
function sendFile(file) {
  if (!file) return
  if (mainWindow && readyWindows.has(mainWindow)) {
    mainWindow.webContents.send('file:opened', file)
  } else {
    pendingFile = file
  }
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  pendingFile = fileFromArgv(process.argv)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  for (const key of Array.from(fileWatchers.keys())) unwatchFile(key)
  if (process.platform !== 'darwin') app.quit()
})

// macOS: open via Finder / "Open with".
app.on('open-file', (event, filePath) => {
  event.preventDefault()
  sendFile(readMdFile(filePath))
})

// Windows / Linux: a second instance was launched (user opened another .md).
app.on('second-instance', (_event, argv) => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
  sendFile(fileFromArgv(argv))
})

// ── IPC handlers ──

ipcMain.on('app:ready', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (win) readyWindows.add(win)
  const initialTab = initialTabs.get(event.sender.id)
  if (initialTab && win) {
    win.webContents.send('tab:detached', initialTab)
    initialTabs.delete(event.sender.id)
  }
  if (pendingFile && win) {
    win.webContents.send('file:opened', pendingFile)
    pendingFile = null
  }
})

ipcMain.handle('app:getStartupFlags', (event) => ({
  hasPendingFile: Boolean(pendingFile),
  hasDetachedTab: initialTabs.has(event.sender.id),
}))

ipcMain.on('window:minimize', (event) => BrowserWindow.fromWebContents(event.sender)?.minimize())
ipcMain.on('window:toggleMaximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return
  if (win.isMaximized()) win.unmaximize()
  else win.maximize()
})
ipcMain.on('window:close', (event) => BrowserWindow.fromWebContents(event.sender)?.close())
ipcMain.on('app:cancel-close', (event) => {
  // The renderer dismissed its save-confirmation dialog. Permit the next OS
  // close request to notify it again instead of leaving the window stuck in a
  // pending-close state.
  const win = BrowserWindow.fromWebContents(event.sender)
  const state = win && closeStates.get(win)
  if (state) state.pending = false
})
ipcMain.on('app:confirm-close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return
  const state = closeStates.get(win) || { allow: false, pending: false }
  state.allow = true
  state.pending = false
  closeStates.set(win, state)
  win.close()
})

ipcMain.handle('tab:detach', async (event, tab, screenPoint) => {
  const source = BrowserWindow.fromWebContents(event.sender)
  if (!source || !tab || typeof tab.id !== 'string') return false
  const bounds = source.getBounds()
  const outside = !screenPoint || screenPoint.x < bounds.x || screenPoint.x > bounds.x + bounds.width || screenPoint.y < bounds.y || screenPoint.y > bounds.y + bounds.height
  if (!outside) return false
  const win = createWindow(tab)
  if (screenPoint && Number.isFinite(screenPoint.x) && Number.isFinite(screenPoint.y)) {
    win.setPosition(Math.max(0, Math.round(screenPoint.x - 300)), Math.max(0, Math.round(screenPoint.y - 30)))
  }
  win.show()
  win.focus()
  return true
})

ipcMain.handle('dialog:openFile', async (event) => {
  const owner = BrowserWindow.fromWebContents(event.sender) || mainWindow
  if (!owner) return null
  const result = await dialog.showOpenDialog(owner, {
    properties: ['openFile'],
    filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'mdx', 'txt'] }],
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return readMdFileAsync(result.filePaths[0])
})

ipcMain.handle('dialog:openBackup', async (event) => {
  const owner = BrowserWindow.fromWebContents(event.sender) || mainWindow
  if (!owner) return null
  const result = await dialog.showOpenDialog(owner, {
    properties: ['openFile'],
    filters: [{ name: 'MarkDesk backup', extensions: ['json'] }],
  })
  if (result.canceled || result.filePaths.length === 0) return null
  try {
    return { path: result.filePaths[0], content: await fsp.readFile(result.filePaths[0], 'utf-8') }
  } catch (err) {
    return { error: String(err) }
  }
})

// Open a previously used Markdown file without showing the native picker.
// Keep the extension check in the main process as the security boundary.
ipcMain.handle('file:openRecent', async (_event, filePath) => {
  if (typeof filePath !== 'string' || !ALLOWED_DOC_EXT.test(filePath)) return null
  return readMdFileAsync(filePath)
})

ipcMain.handle('dialog:openImage', async (event, markdownFilePath) => {
  const owner = BrowserWindow.fromWebContents(event.sender) || mainWindow
  if (!owner) return null
  const result = await dialog.showOpenDialog(owner, {
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'] }],
  })
  if (result.canceled || result.filePaths.length === 0) return null
  const imagePath = result.filePaths[0]
  try {
    // When the document already lives on disk, store the image in a sibling
    // assets/ folder and insert a portable relative link instead of bloating
    // the Markdown source with megabytes of inline base64.
    if (typeof markdownFilePath === 'string' && path.isAbsolute(markdownFilePath)) {
      return await copyImageToAssets(imagePath, markdownFilePath)
    }
    const extension = path.extname(imagePath).slice(1).toLowerCase()
    const mime = ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp' })[extension] || 'application/octet-stream'
    const buffer = await fsp.readFile(imagePath)
    const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`
    return { path: imagePath, markdownPath: dataUrl }
  } catch (err) {
    console.error('Failed to load image:', imagePath, err)
    return null
  }
})

ipcMain.handle('file:save', async (_event, filePath, content) => {
  if (typeof filePath !== 'string' || typeof content !== 'string' || !path.isAbsolute(filePath) || !ALLOWED_DOC_EXT.test(filePath)) {
    return { success: false, error: 'Invalid file path or extension' }
  }
  try {
    markSelfSave(filePath)
    await fsp.writeFile(filePath, content, 'utf-8')
    return { success: true, path: filePath }
  } catch (err) {
    return { success: false, error: String(err) }
  }
})

ipcMain.handle('dialog:saveAs', async (event, defaultName, content) => {
  const owner = BrowserWindow.fromWebContents(event.sender) || mainWindow
  if (!owner) return null
  if (typeof content !== 'string') return { error: 'Invalid file content' }
  const result = await dialog.showSaveDialog(owner, {
    defaultPath: defaultName || 'untitled.md',
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  })
  if (result.canceled || !result.filePath) return null
  try {
    markSelfSave(result.filePath)
    await fsp.writeFile(result.filePath, content, 'utf-8')
    return { path: result.filePath }
  } catch (err) {
    console.error('Save-as failed:', err)
    return { error: String(err) }
  }
})

ipcMain.handle('dialog:exportPDF', async (event, defaultName, html) => {
  const owner = BrowserWindow.fromWebContents(event.sender) || mainWindow
  if (!owner) return null
  if (typeof html !== 'string' || typeof defaultName !== 'string') {
    return { error: 'Invalid PDF export data.' }
  }

  const result = await dialog.showSaveDialog(owner, {
    defaultPath: defaultName || 'untitled.pdf',
    filters: [{ name: 'PDF document', extensions: ['pdf'] }],
  })
  if (result.canceled || !result.filePath) return null

  let pdfWindow = null
  const temporaryHtmlPath = path.join(app.getPath('temp'), `markdesk-pdf-${process.pid}-${Date.now()}.html`)
  try {
    await fsp.writeFile(temporaryHtmlPath, html, 'utf-8')
    pdfWindow = new BrowserWindow({
      show: false,
      backgroundColor: '#ffffff',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    await pdfWindow.loadFile(temporaryHtmlPath)
    await pdfWindow.webContents.executeJavaScript('document.fonts ? document.fonts.ready.then(() => true) : true')
    const pdf = await pdfWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      preferCSSPageSize: true,
    })
    await fsp.writeFile(result.filePath, pdf)
    return { path: result.filePath }
  } catch (err) {
    console.error('PDF export failed:', err)
    return { error: String(err) }
  } finally {
    if (pdfWindow && !pdfWindow.isDestroyed()) pdfWindow.destroy()
    try { await fsp.unlink(temporaryHtmlPath) } catch {}
  }
})

const updateCopy = {
  'zh-CN': {
    checkTitle: '检查更新',
    upToDate: '当前已是最新版本。',
    checkFailed: '暂时无法检查更新，请稍后重试。',
    availableTitle: '发现新版本',
    availableMsg: (v) => `发现 MarkDesk ${v}`,
    availableDetail: (cur) => `当前版本：${cur}\n可以从 GitHub 下载并自动安装新版本。`,
    updateNow: '立即更新',
    remindLater: '稍后提醒',
    skipVersion: '不再提醒此版本',
    downloadFailedTitle: '更新失败',
    downloadFailedMsg: '更新下载失败，请稍后重试或前往 GitHub 手动下载。',
    readyTitle: '更新已下载',
    readyMsg: (v) => `MarkDesk ${v} 已准备就绪。`,
    readyDetail: '立即重启以完成安装，或关闭 MarkDesk 时自动安装。',
    restartNow: '立即重启安装',
    installLater: '稍后安装',
  },
  en: {
    checkTitle: 'Check for Updates',
    upToDate: 'MarkDesk is already up to date.',
    checkFailed: 'Could not check for updates right now. Please try again later.',
    availableTitle: 'Update Available',
    availableMsg: (v) => `MarkDesk ${v} is available`,
    availableDetail: (cur) => `Current version: ${cur}\nYou can download and install the update from GitHub.`,
    updateNow: 'Update Now',
    remindLater: 'Remind Me Later',
    skipVersion: 'Skip This Version',
    downloadFailedTitle: 'Update Failed',
    downloadFailedMsg: 'Failed to download the update. Please try again later or download it from GitHub.',
    readyTitle: 'Update Ready',
    readyMsg: (v) => `MarkDesk ${v} has been downloaded.`,
    readyDetail: 'Restart now to install, or it will install automatically when MarkDesk closes.',
    restartNow: 'Restart & Install',
    installLater: 'Install Later',
  },
}
const getUpdateText = () => updateCopy[currentLanguage] || updateCopy.en

const updatePreferencesPath = () => path.join(app.getPath('userData'), 'update-preferences.json')
const readUpdatePreferences = () => {
  try { return JSON.parse(fs.readFileSync(updatePreferencesPath(), 'utf-8')) }
  catch { return { autoCheck: true, skippedVersion: null } }
}
const writeUpdatePreferences = (next) => fs.writeFileSync(updatePreferencesPath(), JSON.stringify(next, null, 2), 'utf-8')

async function checkForUpdates(manual = false, ownerWindow = mainWindow) {
  if (isDev || updateCheckRunning) return
  updateCheckRunning = true
  manualUpdateCheck = manual
  const copy = getUpdateText()
  if (manual) broadcastUpdateStatus({ state: 'checking' })
  try {
    const result = await autoUpdater.checkForUpdates()
    if (!result?.updateInfo || result.updateInfo.version === app.getVersion()) {
      broadcastUpdateStatus({ state: 'idle' })
      if (manual && ownerWindow) await dialog.showMessageBox(ownerWindow, { type: 'info', title: copy.checkTitle, message: copy.upToDate })
    }
  } catch (error) {
    console.error('Update check failed:', error)
    broadcastUpdateStatus({ state: 'error', message: copy.checkFailed })
    if (manual && ownerWindow) await dialog.showMessageBox(ownerWindow, { type: 'warning', title: copy.checkTitle, message: copy.checkFailed })
  } finally {
    updateCheckRunning = false
    manualUpdateCheck = false
  }
}

autoUpdater.autoDownload = false
autoUpdater.autoInstallOnAppQuit = true
autoUpdater.on('update-available', async (info) => {
  const preferences = readUpdatePreferences()
  if (!mainWindow) return
  if (!manualUpdateCheck && (preferences.skippedVersion === info.version || updatePromptedVersion === info.version)) return
  updatePromptedVersion = info.version
  latestUpdateVersion = info.version
  broadcastUpdateStatus({ state: 'available', version: info.version })
  const copy = getUpdateText()
  if (Notification.isSupported()) {
    new Notification({ title: copy.availableTitle, body: copy.availableMsg(info.version) }).show()
  }
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: copy.availableTitle,
    message: copy.availableMsg(info.version),
    detail: copy.availableDetail(app.getVersion()),
    buttons: [copy.updateNow, copy.remindLater, copy.skipVersion],
    defaultId: 0,
    cancelId: 1,
  })
  if (response === 2) {
    writeUpdatePreferences({ ...preferences, skippedVersion: info.version })
    broadcastUpdateStatus({ state: 'idle' })
  } else if (response === 0) {
    broadcastUpdateStatus({ state: 'downloading', version: info.version, percent: 0, transferred: 0, total: 0, bytesPerSecond: 0 })
    try { await autoUpdater.downloadUpdate() }
    catch {
      broadcastUpdateStatus({ state: 'error', version: info.version, message: copy.downloadFailedMsg })
      await dialog.showMessageBox(mainWindow, { type: 'error', title: copy.downloadFailedTitle, message: copy.downloadFailedMsg })
    }
  } else {
    broadcastUpdateStatus({ state: 'idle' })
  }
})
autoUpdater.on('download-progress', (progress) => {
  broadcastUpdateStatus({
    state: 'downloading',
    version: latestUpdateVersion || updatePromptedVersion || undefined,
    percent: Math.round(progress.percent || 0),
    bytesPerSecond: progress.bytesPerSecond || 0,
    transferred: progress.transferred || 0,
    total: progress.total || 0,
  })
})
autoUpdater.on('update-downloaded', async (info) => {
  latestUpdateVersion = info.version
  broadcastUpdateStatus({ state: 'downloaded', version: info.version })
  const copy = getUpdateText()
  if (Notification.isSupported()) {
    new Notification({ title: copy.readyTitle, body: copy.readyMsg(info.version) }).show()
  }
  if (!mainWindow) return
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'info', title: copy.readyTitle, message: copy.readyMsg(info.version),
    detail: copy.readyDetail,
    buttons: [copy.restartNow, copy.installLater], defaultId: 0, cancelId: 1,
  })
  if (response === 0) quitAndInstallUpdate()
})
autoUpdater.on('error', (error) => {
  console.error('AutoUpdater error:', error)
  broadcastUpdateStatus({ state: 'error', message: getUpdateText().downloadFailedMsg })
})

ipcMain.on('updates:configure', (event, enabled, language) => {
  if (typeof language === 'string') currentLanguage = language
  const preferences = readUpdatePreferences()
  writeUpdatePreferences({ ...preferences, autoCheck: Boolean(enabled) })
  if (updateCheckTimer) {
    clearTimeout(updateCheckTimer)
    updateCheckTimer = null
  }
  if (enabled) {
    const owner = BrowserWindow.fromWebContents(event.sender)
    updateCheckTimer = setTimeout(() => {
      updateCheckTimer = null
      checkForUpdates(false, owner)
    }, 4000)
  }
})
ipcMain.handle('updates:check', (event, language) => {
  if (typeof language === 'string') currentLanguage = language
  return checkForUpdates(true, BrowserWindow.fromWebContents(event.sender))
})
ipcMain.on('updates:install', () => quitAndInstallUpdate())

// ── Workspace folder tree, external file watcher, PNG export, & crash recovery ──
ipcMain.handle('dialog:openFolder', async (event) => {
  const owner = BrowserWindow.fromWebContents(event.sender) || mainWindow
  if (!owner) return null
  const result = await dialog.showOpenDialog(owner, { properties: ['openDirectory'] })
  if (result.canceled || result.filePaths.length === 0) return null
  const rootPath = result.filePaths[0]
  const tree = await scanWorkspaceTree(rootPath)
  return { rootPath, name: path.basename(rootPath), tree }
})

ipcMain.handle('workspace:readTree', async (_event, rootPath) => {
  if (typeof rootPath !== 'string' || !path.isAbsolute(rootPath)) return []
  return scanWorkspaceTree(rootPath)
})

ipcMain.handle('workspace:createFile', async (_event, dirPath, rawName) => {
  if (typeof dirPath !== 'string' || !path.isAbsolute(dirPath) || typeof rawName !== 'string') {
    return { error: 'Invalid file parameters' }
  }
  const cleanName = rawName.trim().replace(/[<>:"/\\|?*]/g, '')
  if (!cleanName) return { error: 'Invalid file name' }
  const finalName = ALLOWED_DOC_EXT.test(cleanName) ? cleanName : `${cleanName}.md`
  const targetPath = path.join(dirPath, finalName)
  try {
    markSelfSave(targetPath)
    await fsp.writeFile(targetPath, '', { encoding: 'utf-8', flag: 'wx' })
    return { path: targetPath, name: finalName, content: '' }
  } catch (err) {
    return { error: String(err) }
  }
})

ipcMain.handle('workspace:deleteFile', async (_event, targetPath) => {
  if (typeof targetPath !== 'string' || !path.isAbsolute(targetPath) || !ALLOWED_DOC_EXT.test(targetPath)) {
    return { success: false, error: 'Invalid file path' }
  }
  try {
    unwatchFile(targetPath)
    await shell.trashItem(targetPath)
    return { success: true }
  } catch (err) {
    return { success: false, error: String(err) }
  }
})

ipcMain.on('file:watch', (_event, filePath) => watchFile(filePath))
ipcMain.on('file:unwatch', (_event, filePath) => unwatchFile(filePath))

ipcMain.handle('dialog:exportPNG', async (event, defaultName, html) => {
  const owner = BrowserWindow.fromWebContents(event.sender) || mainWindow
  if (!owner) return null
  if (typeof html !== 'string' || typeof defaultName !== 'string') {
    return { error: 'Invalid PNG export data.' }
  }
  const result = await dialog.showSaveDialog(owner, {
    defaultPath: defaultName || 'untitled.png',
    filters: [{ name: 'PNG Image', extensions: ['png'] }],
  })
  if (result.canceled || !result.filePath) return null

  let pngWindow = null
  const temporaryHtmlPath = path.join(app.getPath('temp'), `markdesk-png-${process.pid}-${Date.now()}.html`)
  try {
    await fsp.writeFile(temporaryHtmlPath, html, 'utf-8')
    const width = 920
    pngWindow = new BrowserWindow({
      show: false,
      width,
      height: 800,
      useContentSize: true,
      backgroundColor: '#ffffff',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    await pngWindow.loadFile(temporaryHtmlPath)
    const measuredHeight = await pngWindow.webContents.executeJavaScript(`
      (async () => {
        if (document.fonts) await document.fonts.ready;
        const imgs = Array.from(document.images);
        await Promise.all(imgs.map((img) => img.complete ? Promise.resolve() : new Promise((r) => { img.onload = r; img.onerror = r; })));
        return Math.min(16000, Math.max(400, Math.ceil(document.documentElement.scrollHeight + 32)));
      })()
    `)
    pngWindow.setContentSize(width, measuredHeight)
    await new Promise((resolve) => setTimeout(resolve, 150))
    const image = await pngWindow.webContents.capturePage()
    await fsp.writeFile(result.filePath, image.toPNG())
    return { path: result.filePath }
  } catch (err) {
    console.error('PNG export failed:', err)
    return { error: String(err) }
  } finally {
    if (pngWindow && !pngWindow.isDestroyed()) pngWindow.destroy()
    try { await fsp.unlink(temporaryHtmlPath) } catch {}
  }
})

ipcMain.handle('recovery:save', async (_event, drafts) => {
  try {
    if (!Array.isArray(drafts) || drafts.length === 0) {
      try { await fsp.unlink(recoveryFilePath()) } catch {}
      return { success: true }
    }
    await fsp.writeFile(recoveryFilePath(), JSON.stringify({ version: 1, drafts }, null, 2), 'utf-8')
    return { success: true }
  } catch (err) {
    return { success: false, error: String(err) }
  }
})

ipcMain.handle('recovery:load', async () => {
  try {
    const raw = await fsp.readFile(recoveryFilePath(), 'utf-8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed?.drafts) ? parsed.drafts : []
  } catch {
    return []
  }
})

ipcMain.handle('recovery:clear', async () => {
  try { await fsp.unlink(recoveryFilePath()) } catch {}
  return { success: true }
})
