import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('Tauri 2 configuration and capabilities are valid and version-synced', () => {
  const pkg = JSON.parse(read('package.json'))
  const tauriConf = JSON.parse(read('src-tauri/tauri.conf.json'))
  const cap = JSON.parse(read('src-tauri/capabilities/default.json'))
  const cargoToml = read('src-tauri/Cargo.toml')

  assert.equal(tauriConf.version, pkg.version)
  assert.match(cargoToml, new RegExp(`version\\s*=\\s*"${pkg.version.replace(/\./g, '\\.')}"`))
  assert.equal(tauriConf.productName, 'MarkDesk')
  assert.equal(tauriConf.build.frontendDist, '../dist')
  assert.equal(tauriConf.app.windows[0].decorations, false)
  assert.equal(tauriConf.app.security.assetProtocol.enable, true)
  assert.ok(Array.isArray(cap.windows) && cap.windows.includes('main'))
  assert.ok(cap.windows.includes('detached-*'))
})

test('desktopBridge exposes full Electron API parity for Tauri runtime', () => {
  const bridge = read('src/utils/desktopBridge.ts')
  const requiredMethods = [
    'notifyReady',
    'getStartupFlags',
    'minimizeWindow',
    'toggleMaximizeWindow',
    'closeWindow',
    'onCloseRequested',
    'cancelClose',
    'confirmClose',
    'onFileOpen',
    'openFileDialog',
    'openBackupDialog',
    'openRecentFile',
    'openImageDialog',
    'saveFile',
    'saveFileAs',
    'exportPDF',
    'exportPNG',
    'openFolderDialog',
    'readWorkspaceTree',
    'createWorkspaceFile',
    'deleteWorkspaceFile',
    'watchFile',
    'unwatchFile',
    'onExternalFileChange',
    'saveRecoveryDrafts',
    'loadRecoveryDrafts',
    'clearRecoveryDrafts',
    'detachTab',
    'onDetachedTab',
    'configureUpdates',
    'checkForUpdates',
    'installUpdate',
    'onUpdateStatus',
  ]
  for (const method of requiredMethods) {
    assert.match(bridge, new RegExp(`\\b${method}\\s*:`), `desktopBridge missing ${method}`)
  }
})

test('TitleBar enables Tauri frameless window dragging and main.tsx initializes desktopBridge', () => {
  const titleBar = read('src/components/TitleBar.tsx')
  const mainTsx = read('src/main.tsx')
  assert.match(titleBar, /data-tauri-drag-region/)
  assert.match(mainTsx, /initDesktopBridge\(\)/)
})
