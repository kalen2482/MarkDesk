import { invoke, convertFileSrc } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { toPng } from 'html-to-image'

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function subscribeTauriEvent<T>(eventName: string, callback: (payload: T) => void): () => void {
  let active = true
  let unlisten: UnlistenFn | null = null
  void listen<T>(eventName, (event) => {
    if (active) callback(event.payload)
  }).then((fn) => {
    if (!active) fn()
    else unlisten = fn
  })
  return () => {
    active = false
    if (unlisten) {
      unlisten()
      unlisten = null
    }
  }
}

async function renderHtmlToPngBase64(html: string): Promise<string> {
  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.left = '-10000px'
  iframe.style.top = '0'
  iframe.style.width = '900px'
  iframe.style.height = '1200px'
  iframe.style.border = '0'
  iframe.style.visibility = 'hidden'
  document.body.appendChild(iframe)

  try {
    await new Promise<void>((resolve) => {
      iframe.onload = () => resolve()
      iframe.srcdoc = html
    })
    const doc = iframe.contentDocument
    if (!doc || !doc.body) {
      throw new Error('Failed to initialize offscreen PNG renderer')
    }
    const body = doc.body
    const scrollHeight = Math.min(Math.max(body.scrollHeight + 48, 400), 14000)
    iframe.style.height = `${scrollHeight}px`
    await new Promise((r) => setTimeout(r, 120))

    return await toPng(body, {
      pixelRatio: 2,
      cacheBust: true,
      backgroundColor: getComputedStyle(body).backgroundColor || '#ffffff',
      width: 900,
      height: scrollHeight,
    })
  } finally {
    iframe.remove()
  }
}

/**
 * Installs a Tauri 2 compatibility shim onto `window.electronAPI` so the
 * entire React frontend works identically under both Tauri (Rust) and Electron.
 */
export function initDesktopBridge(): void {
  if (!isTauriRuntime()) return

  ;(window as unknown as { __MARKDESK_CONVERT_FILE_SRC__?: (p: string) => string }).__MARKDESK_CONVERT_FILE_SRC__ =
    convertFileSrc

  if (window.electronAPI) return

  window.electronAPI = {
    platform: 'tauri',

    notifyReady: () => {
      void invoke('app_ready')
    },
    getStartupFlags: () => invoke('app_get_startup_flags'),
    minimizeWindow: () => {
      void invoke('window_minimize')
    },
    toggleMaximizeWindow: () => {
      void invoke('window_toggle_maximize')
    },
    closeWindow: () => {
      void invoke('window_close')
    },
    onCloseRequested: (callback) => subscribeTauriEvent('app:close-requested', () => callback()),
    cancelClose: () => {
      void invoke('app_cancel_close')
    },
    confirmClose: () => {
      void invoke('app_confirm_close')
    },

    onFileOpen: (callback) => subscribeTauriEvent('file:opened', callback),
    openFileDialog: () => invoke('dialog_open_file'),
    openBackupDialog: () => invoke('dialog_open_backup'),
    openRecentFile: (filePath) => invoke('file_open_recent', { filePath }),
    openImageDialog: (markdownFilePath) =>
      invoke('dialog_open_image', { markdownFilePath: markdownFilePath ?? null }),

    saveFile: (filePath, content) => invoke('file_save', { filePath, content }),
    saveFileAs: (defaultName, content) => invoke('dialog_save_as', { defaultName, content }),

    exportPDF: (defaultName, html) => invoke('dialog_export_pdf', { defaultName, html }),
    exportPNG: async (defaultName, html) => {
      try {
        const pngBase64 = await renderHtmlToPngBase64(html)
        return await invoke('dialog_export_png', { defaultName, pngBase64 })
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) }
      }
    },

    openFolderDialog: () => invoke('dialog_open_folder'),
    readWorkspaceTree: (rootPath) => invoke('workspace_read_tree', { rootPath }),
    createWorkspaceFile: (dirPath, fileName) =>
      invoke('workspace_create_file', { dirPath, rawName: fileName }),
    deleteWorkspaceFile: (targetPath) => invoke('workspace_delete_file', { targetPath }),

    watchFile: (filePath) => {
      void invoke('file_watch', { filePath })
    },
    unwatchFile: (filePath) => {
      void invoke('file_unwatch', { filePath })
    },
    onExternalFileChange: (callback) => subscribeTauriEvent('file:external-changed', callback),

    saveRecoveryDrafts: (drafts) => invoke('recovery_save', { drafts }),
    loadRecoveryDrafts: () => invoke('recovery_load'),
    clearRecoveryDrafts: () => invoke('recovery_clear'),

    detachTab: (tab, screenPoint) => invoke('tab_detach', { tab, screenPoint }),
    onDetachedTab: (callback) => subscribeTauriEvent('tab:detached', callback),

    configureUpdates: (_enabled, language) => {
      void invoke('updates_configure', { language: language ?? null })
    },
    checkForUpdates: (language) => invoke('updates_check', { language: language ?? null }),
    installUpdate: () => {
      void invoke('updates_install')
    },
    onUpdateStatus: (callback) => subscribeTauriEvent('updates:status', callback),
  }
}
