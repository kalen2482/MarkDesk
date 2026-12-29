export interface PreviewCopyPayload {
  plainText: string
  html: string
}

const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DETAILS', 'DIV', 'DL',
  'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2',
  'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P',
  'PRE', 'SECTION', 'TABLE', 'UL',
])

function getOrderedListItemNumber(li: HTMLElement): number {
  const parent = li.parentElement
  if (!parent || parent.tagName !== 'OL') return 1
  const startAttr = parseInt(parent.getAttribute('start') || '1', 10)
  let current = Number.isFinite(startAttr) ? startAttr : 1
  for (const child of Array.from(parent.children)) {
    if (child.tagName !== 'LI') continue
    const explicitVal = child.getAttribute('value')
    if (explicitVal !== null) {
      const parsed = parseInt(explicitVal, 10)
      if (Number.isFinite(parsed)) current = parsed
    }
    if (child === li) return current
    current += 1
  }
  return current
}

function getElementForNode(node: Node | null): HTMLElement | null {
  if (!node) return null
  return node.nodeType === 1 ? (node as HTMLElement) : node.parentElement
}

function findClosestWithin(node: Node | null, selector: string, boundary: HTMLElement): HTMLElement | null {
  let el = getElementForNode(node)
  while (el && el !== boundary) {
    if (el.matches(selector)) return el
    el = el.parentElement
  }
  return null
}

function getDirectListTextWithoutNestedLists(li: HTMLElement): string {
  const parts: string[] = []
  for (const child of Array.from(li.childNodes)) {
    if (child.nodeType === 1) {
      const tag = (child as HTMLElement).tagName
      if (tag === 'OL' || tag === 'UL') continue
    }
    parts.push(child.textContent || '')
  }
  return parts.join('').replace(/\s+/g, ' ').trim()
}

function serializeInline(node: Node): string {
  if (node.nodeType === 3) {
    return (node.textContent || '').replace(/\r?\n/g, ' ')
  }
  if (node.nodeType !== 1) return ''
  const el = node as HTMLElement
  if (el.tagName === 'BR') return '\n'
  if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'checkbox') return ''
  let out = ''
  for (const child of Array.from(el.childNodes)) {
    out += serializeInline(child)
  }
  return out
}

function serializeList(listEl: HTMLElement, depth: number): string {
  const isOrdered = listEl.tagName === 'OL'
  const startAttr = isOrdered ? parseInt(listEl.getAttribute('start') || '1', 10) : 1
  let counter = Number.isFinite(startAttr) ? startAttr : 1
  const indent = '  '.repeat(depth)
  const lines: string[] = []

  for (const child of Array.from(listEl.children)) {
    if (child.tagName !== 'LI') continue
    const li = child as HTMLElement
    if (isOrdered) {
      const explicitVal = li.getAttribute('value')
      if (explicitVal !== null) {
        const parsed = parseInt(explicitVal, 10)
        if (Number.isFinite(parsed)) counter = parsed
      }
    }

    const checkbox = li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]') as HTMLInputElement | null
    const marker = checkbox
      ? (checkbox.checked ? '- [x] ' : '- [ ] ')
      : (isOrdered ? `${counter}. ` : '- ')

    if (isOrdered) counter += 1

    const inlineSegments: string[] = []
    const nestedBlocks: string[] = []

    for (const liChild of Array.from(li.childNodes)) {
      if (liChild.nodeType === 1) {
        const tag = (liChild as HTMLElement).tagName
        if (tag === 'OL' || tag === 'UL') {
          const nested = serializeList(liChild as HTMLElement, depth + 1)
          if (nested) nestedBlocks.push(nested)
          continue
        }
        if (tag === 'P') {
          const text = serializeInline(liChild).trim()
          if (text) inlineSegments.push(text)
          continue
        }
        if (tag === 'PRE') {
          const code = (liChild.textContent || '').replace(/\r\n/g, '\n').trimEnd()
          if (code) nestedBlocks.push(code)
          continue
        }
      }
      const text = serializeInline(liChild)
      if (text) inlineSegments.push(text)
    }

    const firstLineText = inlineSegments.join('').replace(/[ \t]+/g, ' ').trim()
    lines.push(`${indent}${marker}${firstLineText}`)
    for (const nested of nestedBlocks) {
      lines.push(nested)
    }
  }

  return lines.join('\n')
}

function serializeTable(tableEl: HTMLElement): string {
  const rows: string[] = []
  for (const tr of Array.from(tableEl.querySelectorAll('tr'))) {
    const cells = Array.from(tr.children)
      .filter((c) => c.tagName === 'TH' || c.tagName === 'TD')
      .map((c) => serializeInline(c).replace(/\s+/g, ' ').trim())
    if (cells.length) rows.push(cells.join('\t'))
  }
  return rows.join('\n')
}

export function serializeDomToPlainTextWithLists(container: ParentNode): string {
  const blocks: string[] = []
  let inlineBuffer = ''

  const flushInline = () => {
    const trimmed = inlineBuffer.replace(/[ \t]+/g, ' ').trim()
    if (trimmed) blocks.push(trimmed)
    inlineBuffer = ''
  }

  for (const child of Array.from(container.childNodes)) {
    if (child.nodeType === 3) {
      inlineBuffer += (child.textContent || '').replace(/\r?\n/g, ' ')
      continue
    }
    if (child.nodeType !== 1) continue
    const el = child as HTMLElement
    const tag = el.tagName

    if (!BLOCK_TAGS.has(tag)) {
      inlineBuffer += serializeInline(el)
      continue
    }

    flushInline()

    if (tag === 'OL' || tag === 'UL') {
      const listText = serializeList(el, 0)
      if (listText) blocks.push(listText)
    } else if (tag === 'PRE') {
      const code = (el.textContent || '').replace(/\r\n/g, '\n').trimEnd()
      if (code) blocks.push(code)
    } else if (tag === 'TABLE') {
      const tableText = serializeTable(el)
      if (tableText) blocks.push(tableText)
    } else if (tag === 'HR') {
      blocks.push('---')
    } else if (tag === 'BLOCKQUOTE') {
      const inner = serializeDomToPlainTextWithLists(el)
      if (inner) {
        blocks.push(inner.split('\n').map((line) => `> ${line}`).join('\n'))
      }
    } else if (tag === 'DIV' && el.querySelector('ol, ul, p, h1, h2, h3, h4, h5, h6, pre, table, blockquote')) {
      const inner = serializeDomToPlainTextWithLists(el)
      if (inner) blocks.push(inner)
    } else {
      const text = serializeInline(el).replace(/[ \t]+/g, ' ').trim()
      if (text) blocks.push(text)
    }
  }

  flushInline()
  return blocks.join('\n\n')
}

/**
 * Builds clipboard `text/plain` and `text/html` payloads for a Preview selection
 * while preserving CSS list markers (`1.`, `2.`, `-`, `- [x]`) that browsers
 * normally drop from `::marker` pseudo-elements.
 *
 * Returns `null` when the selection does not involve any list items (so the
 * browser's native copy behavior handles ordinary text/code selections).
 */
export function buildPreviewCopyPayload(range: Range, previewRoot: HTMLElement): PreviewCopyPayload | null {
  if (range.collapsed) return null

  const startLi = findClosestWithin(range.startContainer, 'li', previewRoot)
  const endLi = findClosestWithin(range.endContainer, 'li', previewRoot)

  const fragment = range.cloneContents()
  const hasClonedListItems = Boolean(fragment.querySelector('li'))

  if (!startLi && !endLi && !hasClonedListItems) {
    return null
  }

  // Case 1: selection stays inside a single <li>.
  // Only include the list marker when the user selected the whole item's text
  // (avoid prepending "3. " when copying a single word inside an item).
  if (startLi && startLi === endLi && !hasClonedListItems) {
    const selectedText = range.toString().replace(/\s+/g, ' ').trim()
    const fullItemText = getDirectListTextWithoutNestedLists(startLi)
    if (!selectedText || !fullItemText || selectedText !== fullItemText) {
      return null
    }
    const parentList = startLi.parentElement
    if (!parentList || (parentList.tagName !== 'OL' && parentList.tagName !== 'UL')) {
      return null
    }
    const wrapper = document.createElement('div')
    const listClone = document.createElement(parentList.tagName.toLowerCase())
    if (parentList.tagName === 'OL') {
      const itemNum = getOrderedListItemNumber(startLi)
      if (itemNum !== 1) listClone.setAttribute('start', String(itemNum))
    }
    const liClone = document.createElement('li')
    liClone.appendChild(fragment)
    listClone.appendChild(liClone)
    wrapper.appendChild(listClone)
    return {
      plainText: serializeDomToPlainTextWithLists(wrapper),
      html: wrapper.innerHTML,
    }
  }

  // Case 2: selection spans multiple items or mixes paragraphs + lists.
  const wrapper = document.createElement('div')
  wrapper.appendChild(fragment)

  // If the selection started inside an <ol><li>, preserve the true starting number.
  if (startLi && startLi.parentElement?.tagName === 'OL') {
    const startNumber = getOrderedListItemNumber(startLi)
    if (wrapper.firstElementChild?.tagName === 'LI') {
      const ol = document.createElement('ol')
      if (startNumber !== 1) ol.setAttribute('start', String(startNumber))
      while (wrapper.firstChild) ol.appendChild(wrapper.firstChild)
      wrapper.appendChild(ol)
    } else if (wrapper.firstElementChild?.tagName === 'OL' && startNumber !== 1 && !wrapper.firstElementChild.hasAttribute('start')) {
      wrapper.firstElementChild.setAttribute('start', String(startNumber))
    }
  } else if (startLi && startLi.parentElement?.tagName === 'UL' && wrapper.firstElementChild?.tagName === 'LI') {
    const ul = document.createElement('ul')
    while (wrapper.firstChild) ul.appendChild(wrapper.firstChild)
    wrapper.appendChild(ul)
  }

  const plainText = serializeDomToPlainTextWithLists(wrapper)
  if (!plainText) return null

  return {
    plainText,
    html: wrapper.innerHTML,
  }
}
