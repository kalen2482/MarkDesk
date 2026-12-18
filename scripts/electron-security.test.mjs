import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'

const main = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8')
const preload = fs.readFileSync(new URL('../electron/preload.cjs', import.meta.url), 'utf8')
const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')

test('onCloseRequested returns an unsubscribe function and App cleans it up', () => {
  assert.match(preload, /onCloseRequested:\s*\(callback\)\s*=>\s*\{[\s\S]*?removeListener\('app:close-requested',\s*listener\)/)
  assert.match(app, /return api\.onCloseRequested\(/)
})

test('file:save enforces absolute path and allowed Markdown extension', () => {
  assert.match(main, /ipcMain\.handle\('file:save',[\s\S]*?path\.isAbsolute\(filePath\)[\s\S]*?ALLOWED_DOC_EXT\.test\(filePath\)/)
  assert.match(main, /await fsp\.writeFile\(filePath,\s*content,\s*'utf-8'\)/)
})

test('dialog:openImage stores images in sibling assets/ for saved documents', () => {
  assert.match(main, /async function copyImageToAssets\(imagePath,\s*markdownFilePath\)/)
  assert.match(main, /if \(typeof markdownFilePath === 'string' && path\.isAbsolute\(markdownFilePath\)\)[\s\S]*?copyImageToAssets/)
})

test('autoUpdater quitAndInstall unlocks window close guards before restarting', () => {
  assert.match(main, /BrowserWindow\.getAllWindows\(\)\.forEach\(\(win\) => closeStates\.set\(win,\s*\{\s*allow:\s*true,\s*pending:\s*false\s*\}\)\)[\s\S]*?autoUpdater\.quitAndInstall/)
})
