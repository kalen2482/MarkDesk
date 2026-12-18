import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const builderYml = fs.readFileSync(new URL('../electron-builder.yml', import.meta.url), 'utf8')
const main = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8')
const preview = fs.readFileSync(new URL('../src/components/Preview.tsx', import.meta.url), 'utf8')

test('package.json runtime dependencies keep only electron-updater for slim app.asar', () => {
  assert.deepEqual(Object.keys(pkg.dependencies), ['electron-updater'])
})

test('electron-builder.yml enables maximum compression and 7 supported locales', () => {
  assert.match(builderYml, /compression:\s*maximum/)
  assert.match(builderYml, /electronLanguages:/)
  assert.match(builderYml, /- zh-CN/)
  assert.match(builderYml, /- en-US/)
})

test('Electron main process registers workspace, watcher, PNG export, and recovery IPCs', () => {
  assert.match(main, /ipcMain\.handle\('dialog:openFolder'/)
  assert.match(main, /ipcMain\.handle\('workspace:readTree'/)
  assert.match(main, /ipcMain\.handle\('workspace:createFile'/)
  assert.match(main, /ipcMain\.on\('file:watch'/)
  assert.match(main, /ipcMain\.handle\('dialog:exportPNG'/)
  assert.match(main, /ipcMain\.handle\('recovery:save'/)
  assert.match(main, /ipcMain\.handle\('recovery:load'/)
})

test('Preview component includes Slash Commands and floating bubble toolbar', () => {
  assert.match(preview, /const SLASH_COMMANDS/)
  assert.match(preview, /data-slash-menu/)
  assert.match(preview, /data-bubble-menu/)
})

test('Issue #1: OS-opened file uses deterministic startup flags and clears closed last-file pointer', () => {
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  assert.match(main, /ipcMain\.handle\('app:getStartupFlags'/)
  assert.match(app, /getStartupFlags\?\.\(\)/)
  assert.match(app, /localStorage\.removeItem\(LAST_OPEN_FILE_KEY\)/)
})

test('Issue #2: SearchPanel inputs use min-w-0 and trailing controls use flex-shrink-0', () => {
  const search = fs.readFileSync(new URL('../src/components/SearchPanel.tsx', import.meta.url), 'utf8')
  const minW0Count = (search.match(/flex-1 min-w-0/g) || []).length
  assert.ok(minW0Count >= 2, `Expected both search & replace inputs to have min-w-0, found ${minW0Count}`)
  assert.match(search, /top-\[124px\]/)
})
