import React, { useRef, useEffect, useCallback, useDeferredValue, useState } from 'react'
import { renderMarkdown } from '../utils/markdown'
import { highlightCodeBlocks } from '../utils/codeHighlight'
import { htmlToMarkdown } from '../utils/htmlToMarkdown'
import { selectPastedMarkdown } from '../utils/clipboardMarkdown'
import { buildPreviewCopyPayload } from '../utils/previewCopy'
import { dispatchRtAction } from '../utils/richTextActions'
import { translateUiText, useI18n } from '../i18n'
import '../styles/preview.css'
import type { Settings } from '../types'

const SLASH_COMMANDS: Array<{ label: string; hint: string; action: string; value?: string }> = [
  { label: '标题 1', hint: 'H1', action: 'heading', value: '1' },
  { label: '标题 2', hint: 'H2', action: 'heading', value: '2' },
  { label: '标题 3', hint: 'H3', action: 'heading', value: '3' },
  { label: '无序列表', hint: '•', action: 'unordered-list' },
  { label: '任务列表', hint: '☐', action: 'task-list' },
  { label: '引用块', hint: '”', action: 'quote' },
  { label: '表格', hint: '3×3', action: 'table' },
  { label: '代码块', hint: '</>', action: 'codeblock' },
  { label: '数学公式', hint: 'Σ', action: 'formula' },
  { label: 'Mermaid 图表', hint: '◇', action: 'mermaid' },
  { label: '提示块', hint: 'i', action: 'callout' },
  { label: '分隔线', hint: '—', action: 'hr' },
]

type MermaidApi = typeof import('mermaid')['default']

type TableAction = 'insert-row-above' | 'insert-row-below' | 'delete-row' | 'insert-column-left' | 'insert-column-right' | 'delete-column'

interface TableMenuState {
  x: number
  y: number
  table: HTMLTableElement
  row: HTMLTableRowElement
  cellIndex: number
}

let mermaidPromise: Promise<MermaidApi> | null = null
const loadMermaid = () => {
  if (!mermaidPromise) mermaidPromise = import('mermaid').then((module) => module.default)
  return mermaidPromise
}

interface PreviewProps {
  content: string
  scrollSync: number
  onScroll: (ratio: number) => void
  settings: Settings
  onHeadingClick?: (line: number) => void
  /** Whether the preview is editable (contenteditable) */
  editable?: boolean
  /** Called when user edits the preview HTML (debounced) */
  onHtmlChange?: (markdown: string) => void
  /** Source of the current sync update, to prevent loops */
  syncSource?: 'editor' | 'preview' | null
  /** Absolute path of the open Markdown document, for resolving local images. */
  sourcePath?: string
  /** Markdown dialect (GFM / CommonMark / Original). */
  dialect?: string
  /** Current workspace layout, used to choose a responsive reading width. */
  layoutMode?: 'split' | 'visual'
  searchQuery?: string
  searchCaseSensitive?: boolean
  searchUseRegex?: boolean
  currentSearchMatch?: number
  /** Callback for actions triggered from the visual floating toolbar (e.g. Link modal). */
  onVisualAction?: (action: string, value?: string) => void
}

export const Preview: React.FC<PreviewProps> = ({
  content,
  scrollSync,
  onScroll,
  settings,
  onHeadingClick,
  editable = false,
  onHtmlChange,
  syncSource,
  sourcePath,
  dialect = 'GFM',
  layoutMode = 'visual',
  searchQuery = '',
  searchCaseSensitive = false,
  searchUseRegex = false,
  currentSearchMatch = 0,
  onVisualAction,
}) => {
  const { language } = useI18n()
  const containerRef = useRef<HTMLDivElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const [renderedHtml, setRenderedHtml] = useState('')
  const isInternalUpdate = useRef(false)
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [isDark, setIsDark] = useState(false)
  const [tableMenu, setTableMenu] = useState<TableMenuState | null>(null)
  const [slashMenu, setSlashMenu] = useState<{ x: number; y: number; selectedIndex: number } | null>(null)
  const [bubbleMenu, setBubbleMenu] = useState<{ x: number; y: number } | null>(null)
  const selectedImageRef = useRef<HTMLImageElement | null>(null)
  const syncingScrollRef = useRef(false)
  const hasMountedInitialRender = useRef(false)
  const deferredContent = useDeferredValue(content)
  const renderContent = content.length >= 40_000 ? deferredContent : content

  // Mermaid is intentionally loaded only when a document actually contains a diagram.
  useEffect(() => {
    setIsDark(document.documentElement.classList.contains('dark'))
  }, [])

  // Re-render diagrams when the theme changes, without eagerly loading Mermaid.
  useEffect(() => {
    const observer = new MutationObserver(() => {
      const darkMode = document.documentElement.classList.contains('dark')
      if (darkMode !== isDark) {
        setIsDark(darkMode)
        if (previewRef.current) {
          previewRef.current.querySelectorAll('.mermaid-diagram svg').forEach(svg => svg.remove())
        }
      }
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [isDark])

  // ── Render markdown when content changes from editor ──
  // Check syncSource prop directly (not a ref) so it's always in sync with content
  useEffect(() => {
    // Skip an update coming from the currently mounted visual editor so the
    // caret is not lost. A newly mounted preview has no DOM to preserve and
    // must render even when the latest update originated from the preview.
    if (syncSource === 'preview' && hasMountedInitialRender.current) {
      return
    }

    isInternalUpdate.current = true
    const html = renderMarkdown(renderContent, sourcePath, dialect)
    setRenderedHtml(html)
    hasMountedInitialRender.current = true
    requestAnimationFrame(() => {
      isInternalUpdate.current = false
    })
  }, [dialect, renderContent, sourcePath, syncSource])

  // Code highlighting is a progressive enhancement. Plain code appears first;
  // highlight.js is downloaded only when fenced code is present.
  useEffect(() => {
    const root = previewRef.current
    if (!root || !renderedHtml) return
    let cancelled = false
    const run = () => {
      if (!cancelled) void highlightCodeBlocks(root)
    }
    const idle = window.requestIdleCallback(run, { timeout: 350 })
    return () => {
      cancelled = true
      window.cancelIdleCallback(idle)
    }
  }, [renderedHtml])

  // Keep preview search highlights separate from the editable DOM. Chromium's
  // CSS Highlight API paints ranges without inserting spans that could leak
  // into Markdown when visual edits are synchronized back to source.
  useEffect(() => {
    const highlights = (CSS as typeof CSS & { highlights?: Map<string, unknown> }).highlights
    const HighlightCtor = (window as typeof window & { Highlight?: new (...ranges: Range[]) => unknown }).Highlight
    const root = previewRef.current
    if (!highlights || !HighlightCtor || !root) return

    highlights.delete('markdesk-search-match')
    highlights.delete('markdesk-search-current')
    if (!searchQuery) return

    let regex: RegExp
    try {
      regex = searchUseRegex
        ? new RegExp(searchQuery, searchCaseSensitive ? 'g' : 'gi')
        : new RegExp(searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), searchCaseSensitive ? 'g' : 'gi')
    } catch {
      return
    }

    const textNodes: Text[] = []
    const offsets: number[] = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let fullText = ''
    let node: Node | null
    while ((node = walker.nextNode())) {
      const textNode = node as Text
      offsets.push(fullText.length)
      textNodes.push(textNode)
      fullText += textNode.data
    }

    const locate = (offset: number) => {
      for (let index = textNodes.length - 1; index >= 0; index--) {
        if (offset >= offsets[index]) return { node: textNodes[index], offset: offset - offsets[index] }
      }
      return null
    }

    const ranges: Range[] = []
    let match: RegExpExecArray | null
    while ((match = regex.exec(fullText)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex++
        continue
      }
      const start = locate(match.index)
      const end = locate(match.index + match[0].length - 1)
      if (start && end) {
        const range = document.createRange()
        range.setStart(start.node, start.offset)
        range.setEnd(end.node, end.offset + 1)
        ranges.push(range)
      }
    }

    if (ranges.length > 0) {
      const currentIndex = Math.min(currentSearchMatch, ranges.length - 1)
      const current = ranges[currentIndex]
      const others = ranges.filter((_, index) => index !== currentIndex)
      if (others.length > 0) highlights.set('markdesk-search-match', new HighlightCtor(...others))
      highlights.set('markdesk-search-current', new HighlightCtor(current))
      const currentElement = current.startContainer.parentElement
      currentElement?.scrollIntoView({ block: 'center', inline: 'nearest' })
    }

    return () => {
      highlights.delete('markdesk-search-match')
      highlights.delete('markdesk-search-current')
    }
  }, [currentSearchMatch, renderedHtml, searchCaseSensitive, searchQuery, searchUseRegex])

  // ── Render mermaid diagrams after HTML is mounted ──
  useEffect(() => {
    if (!previewRef.current || !renderedHtml) return

    const diagrams = previewRef.current.querySelectorAll<HTMLElement>('.mermaid-diagram')
    if (diagrams.length === 0) return

    let cancelled = false
    let observer: IntersectionObserver | null = null
    const pending = new Set<HTMLElement>()
    const renderOne = async (el: HTMLElement) => {
        if (cancelled || el.querySelector('svg')) return
        const raw = el.getAttribute('data-mermaid')
        if (!raw) return
        try {
          const mermaid = await loadMermaid()
          mermaid.initialize({
            startOnLoad: false,
            theme: isDark ? 'dark' : 'default',
            securityLevel: 'strict',
            fontFamily: '-apple-system, system-ui, "Segoe UI", sans-serif',
          })
          const id = `mermaid-${Math.random().toString(36).slice(2)}`
          const { svg } = await mermaid.render(id, decodeURIComponent(raw))
          if (!cancelled) {
            el.innerHTML = svg
          }
        } catch (err) {
          if (!cancelled) {
            el.innerHTML = `<div class="mermaid-error">Mermaid 渲染失败</div>`
          }
        }
    }

    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return
          const element = entry.target as HTMLElement
          observer?.unobserve(element)
          pending.delete(element)
          void renderOne(element)
        })
      }, { root: containerRef.current, rootMargin: '240px 0px' })
      Array.from(diagrams).forEach((diagram) => { pending.add(diagram); observer?.observe(diagram) })
    } else {
      Array.from(diagrams).forEach((diagram) => void renderOne(diagram))
    }
    return () => { cancelled = true; observer?.disconnect(); pending.clear() }
  }, [renderedHtml, isDark])

  // ── Scroll sync ──
  useEffect(() => {
    if (settings.syncScroll && containerRef.current) {
      const maxScroll = containerRef.current.scrollHeight - containerRef.current.clientHeight
      syncingScrollRef.current = true
      containerRef.current.scrollTop = maxScroll * scrollSync
      requestAnimationFrame(() => { syncingScrollRef.current = false })
    }
  }, [scrollSync, settings.syncScroll])

  const handleScroll = () => {
    const el = containerRef.current
    if (!el) return
    if (!settings.syncScroll || syncingScrollRef.current) return
    const maxScroll = el.scrollHeight - el.clientHeight
    if (maxScroll > 0) {
      onScroll(el.scrollTop / maxScroll)
    }
  }

  const handleClick = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement
    const image = target.closest('img') as HTMLImageElement | null
    if (editable && image) {
      selectedImageRef.current?.classList.remove('md-image-selected')
      selectedImageRef.current = image
      image.classList.add('md-image-selected')
      return
    }
    if (!onHeadingClick) return
    const heading = target.closest('h1, h2, h3, h4, h5, h6')
    if (heading) {
      const dataLine = heading.getAttribute('data-line')
      if (dataLine !== null) {
        onHeadingClick(parseInt(dataLine, 10))
        return
      }
      const headingText = heading.textContent || ''
      const lines = content.split('\n')
      for (let i = 0; i < lines.length; i++) {
        const match = lines[i].match(/^#{1,6}\s+(.+?)\s*#*\s*$/)
        if (match && match[1].trim() === headingText.trim()) {
          onHeadingClick(i)
          break
        }
      }
    }
  }, [content, editable, onHeadingClick])

  const syncPreviewToMarkdown = useCallback((force = false) => {
    if (!editable || !onHtmlChange) return
    if (!force && isInternalUpdate.current) return
    if (!previewRef.current) return

    try {
      onHtmlChange(htmlToMarkdown(previewRef.current.innerHTML))
    } catch (err) {
      console.error('htmlToMarkdown error:', err)
    }
  }, [editable, onHtmlChange])

  const handleTableContextMenu = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!editable) return
    const target = e.target as HTMLElement
    const cell = target.closest('td, th') as HTMLTableCellElement | null
    const table = cell?.closest('table') as HTMLTableElement | null
    const row = cell?.parentElement as HTMLTableRowElement | null
    if (!cell || !table || !row || !previewRef.current?.contains(table)) return

    e.preventDefault()
    setTableMenu({ x: e.clientX, y: e.clientY, table, row, cellIndex: cell.cellIndex })
  }, [editable])

  const runTableAction = useCallback((action: TableAction) => {
    if (!tableMenu || !previewRef.current?.contains(tableMenu.table)) return
    const { table, row, cellIndex } = tableMenu
    const inHeader = row.parentElement?.tagName === 'THEAD'
    let focusCell: HTMLTableCellElement | null = null

    if (action === 'insert-row-above' || action === 'insert-row-below') {
      let section = row.parentElement as HTMLTableSectionElement | null
      let newRow: HTMLTableRowElement
      if (inHeader) {
        section = table.tBodies[0] || table.createTBody()
        newRow = section.insertRow(0)
      } else if (section && /^(TBODY|TFOOT)$/.test(section.tagName)) {
        newRow = section.insertRow(row.sectionRowIndex + (action === 'insert-row-above' ? 0 : 1))
      } else {
        section = table.tBodies[0] || table.createTBody()
        newRow = section.insertRow()
      }
      const count = Math.max(1, row.cells.length)
      for (let i = 0; i < count; i++) newRow.insertCell()
      focusCell = newRow.cells[Math.min(cellIndex, newRow.cells.length - 1)]
    } else if (action === 'delete-row') {
      if (inHeader || table.rows.length <= 1) return
      const nextRow = row.nextElementSibling as HTMLTableRowElement | null
      const previousRow = row.previousElementSibling as HTMLTableRowElement | null
      const preferred = nextRow || previousRow
      row.remove()
      focusCell = preferred?.cells[Math.min(cellIndex, (preferred?.cells.length || 1) - 1)] || null
    } else if (action === 'insert-column-left' || action === 'insert-column-right') {
      const insertAt = cellIndex + (action === 'insert-column-right' ? 1 : 0)
      Array.from(table.rows).forEach((tableRow) => {
        const newCell = document.createElement(tableRow.parentElement?.tagName === 'THEAD' ? 'th' : 'td')
        const reference = tableRow.cells[insertAt] || null
        tableRow.insertBefore(newCell, reference)
        if (tableRow === row) focusCell = newCell
      })
    } else if (action === 'delete-column') {
      const columnCount = Math.max(...Array.from(table.rows, (tableRow) => tableRow.cells.length))
      if (columnCount <= 1) return
      Array.from(table.rows).forEach((tableRow) => {
        const cell = tableRow.cells[cellIndex]
        if (cell) cell.remove()
        if (tableRow === row) focusCell = tableRow.cells[Math.min(cellIndex, tableRow.cells.length - 1)] || null
      })
    }

    setTableMenu(null)
    if (focusCell && previewRef.current) {
      previewRef.current.focus()
      const selection = window.getSelection()
      const range = document.createRange()
      range.selectNodeContents(focusCell)
      range.collapse(true)
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current)
      debounceTimer.current = null
    }
    syncPreviewToMarkdown(true)
  }, [syncPreviewToMarkdown, tableMenu])

  useEffect(() => {
    if (!tableMenu) return
    const dismiss = (event: MouseEvent) => {
      if (!(event.target as HTMLElement).closest('[data-table-edit-menu]')) setTableMenu(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTableMenu(null)
    }
    document.addEventListener('mousedown', dismiss)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', dismiss)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [tableMenu])

  // ── Floating selection bubble toolbar & Slash command helpers ──
  const updateBubbleMenu = useCallback(() => {
    if (!editable || !previewRef.current) {
      setBubbleMenu(null)
      return
    }
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !sel.toString().trim()) {
      setBubbleMenu(null)
      return
    }
    const range = sel.getRangeAt(0)
    if (!previewRef.current.contains(range.commonAncestorContainer)) {
      setBubbleMenu(null)
      return
    }
    const rect = range.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) {
      setBubbleMenu(null)
      return
    }
    setBubbleMenu({
      x: Math.max(120, Math.min(window.innerWidth - 120, rect.left + rect.width / 2)),
      y: Math.max(48, rect.top - 44),
    })
  }, [editable])

  const executeSlashCommand = useCallback((cmd: { action: string; value?: string }) => {
    const sel = window.getSelection()
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0)
      if (range.startContainer.nodeType === Node.TEXT_NODE && range.startOffset > 0) {
        const textNode = range.startContainer as Text
        if (textNode.data[range.startOffset - 1] === '/') {
          textNode.deleteData(range.startOffset - 1, 1)
          const nextRange = document.createRange()
          nextRange.setStart(textNode, Math.max(0, range.startOffset - 1))
          nextRange.collapse(true)
          sel.removeAllRanges()
          sel.addRange(nextRange)
        }
      }
    }
    setSlashMenu(null)
    if (onVisualAction) onVisualAction(cmd.action, cmd.value)
    else dispatchRtAction(cmd.action, cmd.value)
  }, [onVisualAction])

  useEffect(() => {
    if (!slashMenu && !bubbleMenu) return
    const dismiss = (event: MouseEvent) => {
      const target = event.target as HTMLElement
      if (!target.closest('[data-slash-menu]')) setSlashMenu(null)
      if (!target.closest('[data-bubble-menu]') && !target.closest('.md-preview')) setBubbleMenu(null)
    }
    document.addEventListener('mousedown', dismiss)
    return () => document.removeEventListener('mousedown', dismiss)
  }, [bubbleMenu, slashMenu])

  // ── Handle contenteditable input (debounced) ──
  const handleInput = useCallback((event?: React.FormEvent<HTMLDivElement>) => {
    if (!editable || !onHtmlChange) return
    if (isInternalUpdate.current) return

    // Detect Notion-style `/` slash command trigger at caret
    const sel = window.getSelection()
    if (sel && sel.isCollapsed && sel.rangeCount > 0 && previewRef.current) {
      const range = sel.getRangeAt(0)
      if (range.startContainer.nodeType === Node.TEXT_NODE && previewRef.current.contains(range.startContainer)) {
        const before = (range.startContainer as Text).data.slice(0, range.startOffset)
        if (/(?:^|\s)\/$/.test(before)) {
          const rect = range.getBoundingClientRect()
          if (rect.height > 0) {
            setSlashMenu({
              x: Math.min(rect.left, window.innerWidth - 230),
              y: Math.min(rect.bottom + 6, window.innerHeight - 320),
              selectedIndex: 0,
            })
          }
        } else {
          setSlashMenu(null)
        }
      } else {
        setSlashMenu(null)
      }
    }

    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current)
    }

    // Cut is a discrete edit. Commit it to MarkDesk's Markdown history before
    // the user can click Undo or press Ctrl+Z; otherwise the normal typing
    // debounce leaves the history stack one operation behind.
    const inputType = (event?.nativeEvent as InputEvent | undefined)?.inputType
    if (inputType === 'deleteByCut') {
      debounceTimer.current = null
      syncPreviewToMarkdown(true)
      return
    }

    debounceTimer.current = setTimeout(() => {
      syncPreviewToMarkdown()
    }, 500) // 500ms debounce
  }, [editable, onHtmlChange, syncPreviewToMarkdown])

  // Chromium owns the native cut operation inside contenteditable, while
  // MarkDesk owns the Markdown undo stack. Flush the DOM once before the
  // browser removes the selection (including any still-debounced typing), then
  // force another sync after the native cut has completed. This gives Undo two
  // adjacent snapshots: immediately before and immediately after the cut.
  const handleCut = useCallback(() => {
    if (!editable || !previewRef.current) return

    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current)
      debounceTimer.current = null
    }

    syncPreviewToMarkdown(true)
    requestAnimationFrame(() => syncPreviewToMarkdown(true))
  }, [editable, syncPreviewToMarkdown])

  // Paste Markdown as Markdown rather than as literal contenteditable text.
  // Plain text is canonical; rich HTML is converted only when plain text is
  // unavailable, then the selected Markdown is rendered to safe insertion HTML.
  const handlePaste = useCallback((e: React.ClipboardEvent<HTMLDivElement>) => {
    if (!editable || !previewRef.current) return

    const plainText = e.clipboardData.getData('text/plain')
    const clipboardHtml = e.clipboardData.getData('text/html')
    if (!plainText && !clipboardHtml) return

    e.preventDefault()
    let convertedHtml = ''
    if (clipboardHtml) {
      try {
        convertedHtml = htmlToMarkdown(clipboardHtml)
      } catch (err) {
        console.error('Clipboard HTML conversion error:', err)
      }
    }

    const markdown = selectPastedMarkdown(plainText, convertedHtml)
    if (!markdown) return

    const preview = previewRef.current
    const selection = window.getSelection()
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null
    const canInsertAtSelection = !!range && preview.contains(range.commonAncestorContainer)
    // The rendered fragment carries its exact source. htmlToMarkdown extracts
    // this wrapper as one protected placeholder instead of letting Turndown
    // escape numbered heading text such as `1.` into `1\.`.
    const renderedPaste = renderMarkdown(markdown, sourcePath, dialect)
    const html = `<div class="md-paste-source" data-md-paste-source="${encodeURIComponent(markdown)}">${renderedPaste}</div>`

    if (canInsertAtSelection && range) {
      range.deleteContents()
      const fragment = range.createContextualFragment(html)
      const lastNode = fragment.lastChild
      range.insertNode(fragment)
      if (lastNode) {
        range.setStartAfter(lastNode)
        range.collapse(true)
        selection?.removeAllRanges()
        selection?.addRange(range)
      }
    } else {
      preview.insertAdjacentHTML('beforeend', html)
    }

    preview.focus()
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    // Paste is a discrete user operation. Commit the canonical Markdown
    // source directly even if a preceding source render still has its
    // internal-update guard set; otherwise the right pane changes while the
    // left source remains stale until a later edit.
    if (onHtmlChange) {
      try {
        onHtmlChange(htmlToMarkdown(preview.innerHTML))
      } catch (err) {
        console.error('htmlToMarkdown paste error:', err)
      }
    }
  }, [dialect, editable, onHtmlChange, sourcePath])

  // Preserve CSS list markers (1., 2., -, - [x]) when copying selections from
  // Preview/Visual mode, since browsers omit `::marker` pseudo-elements from
  // `text/plain` clipboard output by default.
  const handleCopy = useCallback((e: React.ClipboardEvent<HTMLDivElement>) => {
    const preview = previewRef.current
    if (!preview) return
    const selection = window.getSelection()
    if (!selection || !selection.rangeCount || selection.isCollapsed) return
    const range = selection.getRangeAt(0)
    if (!preview.contains(range.commonAncestorContainer)) return

    const payload = buildPreviewCopyPayload(range, preview)
    if (!payload) return

    e.preventDefault()
    e.clipboardData.setData('text/plain', payload.plainText)
    e.clipboardData.setData('text/html', payload.html)
  }, [])

  // Cleanup debounce timer
  useEffect(() => {
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
    }
  }, [])

  // ── Handle Enter key in contenteditable for list continuation ──
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!editable) return

    if (slashMenu) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSlashMenu((prev) => prev ? { ...prev, selectedIndex: (prev.selectedIndex + 1) % SLASH_COMMANDS.length } : null)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSlashMenu((prev) => prev ? { ...prev, selectedIndex: (prev.selectedIndex - 1 + SLASH_COMMANDS.length) % SLASH_COMMANDS.length } : null)
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        executeSlashCommand(SLASH_COMMANDS[slashMenu.selectedIndex])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setSlashMenu(null)
        return
      }
    }

    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedImageRef.current) {
      e.preventDefault()
      selectedImageRef.current.remove()
      selectedImageRef.current = null
      handleInput()
      return
    }

    // Enter: handle list/blockquote continuation
    if (e.key === 'Enter' && !e.shiftKey) {
      const sel = window.getSelection()
      if (!sel || !sel.rangeCount) return
      const range = sel.getRangeAt(0)
      const container = range.startContainer
      const block = (container.nodeType === 3 ? container.parentElement : container as HTMLElement)?.closest('li, blockquote')
      if (block) {
        // Let default behavior handle it, but we could enhance later
      }
    }

    // Backspace at start of block: prevent breaking callout/mermaid containers
    if (e.key === 'Backspace') {
      const sel = window.getSelection()
      if (!sel || !sel.rangeCount) return
      const range = sel.getRangeAt(0)
      if (range.collapsed && range.startOffset === 0) {
        const container = (range.startContainer.nodeType === 3
          ? range.startContainer.parentElement
          : range.startContainer as HTMLElement)
        const protectedEl = container?.closest('.mermaid-diagram, .katex-block, .md-toc-wrapper')
        if (protectedEl) {
          e.preventDefault()
        }
      }
    }
  }, [editable, executeSlashCommand, handleInput, slashMenu])

  const activeTheme = settings.previewTheme || 'notion'

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      onClick={handleClick}
      role="region"
      aria-label="预览"
      className={`h-full overflow-y-auto bg-white dark:bg-dark-bg ${activeTheme === 'sepia' ? 'md-preview-container-sepia' : ''}`}
    >
      <div
        ref={previewRef}
        className={`md-preview md-preview-page md-preview-layout-${layoutMode} md-preview-theme-${activeTheme} mx-auto ${editable ? 'contenteditable-preview' : ''}`}
        contentEditable={editable}
        suppressContentEditableWarning
        onInput={handleInput}
        onCopy={handleCopy}
        onCut={handleCut}
        onPaste={handlePaste}
        onKeyDown={handleKeyDown}
        onMouseUp={updateBubbleMenu}
        onKeyUp={updateBubbleMenu}
        onContextMenu={handleTableContextMenu}
        spellCheck={settings.spellCheck}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
      {bubbleMenu && editable && (
        <div
          data-bubble-menu
          role="toolbar"
          aria-label="快捷格式工具栏"
          className="fixed z-[195] flex items-center gap-0.5 -translate-x-1/2 rounded-lg border border-whisper-border bg-white/95 px-1.5 py-1 shadow-xl backdrop-blur dark:border-dark-border dark:bg-dark-panel/95"
          style={{ left: bubbleMenu.x, top: bubbleMenu.y }}
        >
          {[
            { label: 'B', title: '加粗', action: 'bold', cls: 'font-bold' },
            { label: 'I', title: '斜体', action: 'italic', cls: 'italic' },
            { label: 'S', title: '删除线', action: 'strikethrough', cls: 'line-through' },
            { label: '</>', title: '行内代码', action: 'code', cls: 'font-mono text-[11px]' },
            { label: '高亮', title: '高亮标记', action: 'highlight', cls: 'text-xs' },
            { label: '链接', title: '插入超链接', action: 'link', cls: 'text-xs text-notion-blue dark:text-blue-400' },
          ].map((btn) => (
            <button
              key={btn.action}
              type="button"
              title={btn.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setBubbleMenu(null)
                if (onVisualAction) onVisualAction(btn.action)
                else dispatchRtAction(btn.action)
              }}
              className={`rounded px-2 py-1 text-xs text-near-black hover:bg-gray-100 dark:text-dark-text dark:hover:bg-white/10 ${btn.cls}`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      )}
      {slashMenu && editable && (
        <div
          data-slash-menu
          role="menu"
          aria-label="斜杠快捷插入"
          className="fixed z-[200] w-[210px] max-h-[300px] overflow-y-auto rounded-xl border border-whisper-border bg-white py-1.5 shadow-2xl dark:border-dark-border dark:bg-dark-panel"
          style={{ left: slashMenu.x, top: slashMenu.y }}
        >
          <div className="px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-warm-gray-400">快捷插入</div>
          {SLASH_COMMANDS.map((cmd, idx) => (
            <button
              key={cmd.label}
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setSlashMenu((prev) => prev ? { ...prev, selectedIndex: idx } : null)}
              onClick={() => executeSlashCommand(cmd)}
              className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-sm transition-colors ${
                idx === slashMenu.selectedIndex
                  ? 'bg-notion-blue-bg text-notion-blue dark:bg-blue-900/30 dark:text-blue-400'
                  : 'text-near-black hover:bg-warm-white dark:text-dark-text dark:hover:bg-white/5'
              }`}
            >
              <span>{cmd.label}</span>
              <span className="text-xs text-warm-gray-400 font-mono">{cmd.hint}</span>
            </button>
          ))}
        </div>
      )}
      {tableMenu && (() => {
        const isHeader = tableMenu.row.parentElement?.tagName === 'THEAD'
        const columnCount = Math.max(...Array.from(tableMenu.table.rows, (row) => row.cells.length))
        const items: Array<{ action: TableAction; label: string; disabled?: boolean }> = [
          { action: 'insert-row-above', label: '在上方插入行', disabled: isHeader },
          { action: 'insert-row-below', label: '在下方插入行' },
          { action: 'delete-row', label: '删除行', disabled: isHeader || tableMenu.table.rows.length <= 1 },
          { action: 'insert-column-left', label: '在左侧插入列' },
          { action: 'insert-column-right', label: '在右侧插入列' },
          { action: 'delete-column', label: '删除列', disabled: columnCount <= 1 },
        ]
        return (
          <div
            data-table-edit-menu
            role="menu"
            className="fixed z-[200] min-w-48 rounded-md border border-gray-200 bg-white py-1 shadow-xl dark:border-dark-border dark:bg-dark-surface"
            style={{ left: Math.min(tableMenu.x, window.innerWidth - 210), top: Math.min(tableMenu.y, window.innerHeight - 250) }}
          >
            {items.map((item, index) => (
              <React.Fragment key={item.action}>
                {index === 3 && <div className="my-1 border-t border-gray-200 dark:border-dark-border" />}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => runTableAction(item.action)}
                  className="block w-full px-3 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40 dark:text-dark-text dark:hover:bg-dark-hover"
                >
                  {translateUiText(language, item.label)}
                </button>
              </React.Fragment>
            ))}
          </div>
        )
      })()}
    </div>
  )
}
