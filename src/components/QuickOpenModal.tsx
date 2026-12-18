import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { FileTab, RecentFile, WorkspaceNode } from '../types'

export interface QuickOpenItem {
  key: string
  name: string
  subtitle: string
  source: 'tab' | 'workspace' | 'recent'
  tabId?: string
  filePath?: string
}

interface QuickOpenModalProps {
  visible: boolean
  onClose: () => void
  tabs: FileTab[]
  workspaceTree: WorkspaceNode[]
  workspaceRoot: string | null
  recentFiles: RecentFile[]
  onSelectTab: (tabId: string) => void
  onSelectFilePath: (filePath: string) => void
}

function flattenWorkspaceFiles(nodes: WorkspaceNode[], root: string | null): Array<{ name: string; path: string; rel: string }> {
  const out: Array<{ name: string; path: string; rel: string }> = []
  const prefix = root ? root.replace(/[\\/]+$/, '') : ''
  const walk = (list: WorkspaceNode[]) => {
    for (const node of list) {
      if (node.kind === 'directory' && node.children) {
        walk(node.children)
      } else if (node.kind === 'file') {
        const rel = prefix && node.path.startsWith(prefix)
          ? node.path.slice(prefix.length).replace(/^[\\/]/, '')
          : node.path
        out.push({ name: node.name, path: node.path, rel })
      }
    }
  }
  walk(nodes)
  return out
}

export const QuickOpenModal: React.FC<QuickOpenModalProps> = ({
  visible,
  onClose,
  tabs,
  workspaceTree,
  workspaceRoot,
  recentFiles,
  onSelectTab,
  onSelectFilePath,
}) => {
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (visible) {
      setQuery('')
      setSelectedIndex(0)
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [visible])

  const allItems = useMemo<QuickOpenItem[]>(() => {
    const items: QuickOpenItem[] = []
    const seenPaths = new Set<string>()

    for (const tab of tabs) {
      if (tab.filePath) seenPaths.add(tab.filePath.toLowerCase())
      items.push({
        key: `tab:${tab.id}`,
        name: tab.name,
        subtitle: tab.filePath || '已打开标签页',
        source: 'tab',
        tabId: tab.id,
        filePath: tab.filePath,
      })
    }

    for (const file of flattenWorkspaceFiles(workspaceTree, workspaceRoot)) {
      if (seenPaths.has(file.path.toLowerCase())) continue
      seenPaths.add(file.path.toLowerCase())
      items.push({
        key: `ws:${file.path}`,
        name: file.name,
        subtitle: file.rel,
        source: 'workspace',
        filePath: file.path,
      })
    }

    for (const recent of recentFiles) {
      if (seenPaths.has(recent.path.toLowerCase())) continue
      seenPaths.add(recent.path.toLowerCase())
      items.push({
        key: `rec:${recent.path}`,
        name: recent.name,
        subtitle: recent.path,
        source: 'recent',
        filePath: recent.path,
      })
    }

    return items
  }, [recentFiles, tabs, workspaceRoot, workspaceTree])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allItems.slice(0, 30)
    const tokens = q.split(/\s+/).filter(Boolean)
    return allItems
      .filter((item) => {
        const hay = `${item.name} ${item.subtitle}`.toLowerCase()
        return tokens.every((tok) => hay.includes(tok))
      })
      .slice(0, 30)
  }, [allItems, query])

  useEffect(() => {
    setSelectedIndex(0)
  }, [query])

  if (!visible) return null

  const activate = (item: QuickOpenItem | undefined) => {
    if (!item) return
    if (item.tabId) onSelectTab(item.tabId)
    else if (item.filePath) onSelectFilePath(item.filePath)
    onClose()
  }

  const badgeLabel = (source: QuickOpenItem['source']) =>
    source === 'tab' ? '已打开' : source === 'workspace' ? '工作区' : '最近'

  return (
    <div
      className="fixed inset-0 z-[105] flex items-start justify-center bg-black/25 pt-[12vh]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="快速切换文件"
    >
      <div
        className="w-[520px] max-w-[92vw] overflow-hidden rounded-xl border border-whisper-border bg-white shadow-2xl dark:border-dark-border dark:bg-dark-surface"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-whisper-border px-4 py-3 dark:border-dark-border">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-warm-gray-400 flex-shrink-0"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); onClose() }
              else if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex((i) => Math.min(filtered.length - 1, i + 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex((i) => Math.max(0, i - 1)) }
              else if (e.key === 'Enter') { e.preventDefault(); activate(filtered[selectedIndex]) }
            }}
            placeholder="输入文件名快速切换… (Ctrl+P)"
            className="flex-1 bg-transparent text-sm text-near-black outline-none dark:text-dark-text"
          />
          <kbd className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-warm-gray-400 dark:bg-white/10">Esc</kbd>
        </div>
        <div className="max-h-[340px] overflow-y-auto py-1" data-i18n-ignore="true">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-warm-gray-400">未找到匹配文件</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.key}
                type="button"
                onClick={() => activate(item)}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm transition-colors ${
                  idx === selectedIndex
                    ? 'bg-notion-blue-bg text-notion-blue dark:bg-blue-900/30 dark:text-blue-400'
                    : 'text-near-black hover:bg-warm-white dark:text-dark-text dark:hover:bg-white/5'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{item.name}</div>
                  <div className="truncate text-xs text-warm-gray-400">{item.subtitle}</div>
                </div>
                <span className="flex-shrink-0 rounded bg-black/5 px-1.5 py-0.5 text-[10px] text-warm-gray-400 dark:bg-white/10">
                  {badgeLabel(item.source)}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
