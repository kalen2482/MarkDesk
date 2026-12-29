import { describe, expect, it } from 'vitest'
import { serializeDomToPlainTextWithLists } from './previewCopy'

interface MockNode {
  nodeType: number
  textContent: string
  tagName?: string
  type?: string
  checked?: boolean
  attrs?: Record<string, string>
  childNodes: MockNode[]
  children: MockNode[]
  getAttribute?: (name: string) => string | null
  querySelector?: (sel: string) => MockNode | null
  querySelectorAll?: (sel: string) => MockNode[]
}

function txt(value: string): MockNode {
  return { nodeType: 3, textContent: value, childNodes: [], children: [] }
}

function el(tag: string, children: (MockNode | string)[] = [], attrs: Record<string, string> = {}, extra: Partial<MockNode> = {}): MockNode {
  const nodes = children.map((c) => (typeof c === 'string' ? txt(c) : c))
  const elementChildren = nodes.filter((n) => n.nodeType === 1)
  const node: MockNode = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    textContent: nodes.map((n) => n.textContent).join(''),
    attrs,
    childNodes: nodes,
    children: elementChildren,
    getAttribute: (name: string) => (name in attrs ? attrs[name] : null),
    querySelector: (sel: string) => {
      if (sel.includes('checkbox')) {
        for (const c of elementChildren) {
          if (c.tagName === 'INPUT' && c.type === 'checkbox') return c
          if (c.tagName === 'P') {
            const inner = c.children.find((ic) => ic.tagName === 'INPUT' && ic.type === 'checkbox')
            if (inner) return inner
          }
        }
        return null
      }
      const tags = sel.split(',').map((s) => s.trim().toUpperCase())
      const findRec = (cur: MockNode): MockNode | null => {
        for (const c of cur.children) {
          if (c.tagName && tags.includes(c.tagName)) return c
          const deeper = findRec(c)
          if (deeper) return deeper
        }
        return null
      }
      return findRec(node)
    },
    querySelectorAll: (sel: string) => {
      const target = sel.trim().toUpperCase()
      const result: MockNode[] = []
      const walk = (cur: MockNode) => {
        for (const c of cur.children) {
          if (c.tagName === target) result.push(c)
          walk(c)
        }
      }
      walk(node)
      return result
    },
    ...extra,
  }
  return node
}

describe('previewCopy list-marker serialization', () => {
  it('preserves ordered list numbers alongside paragraphs and headings', () => {
    const root = el('div', [
      el('p', ['以下为周报正文：']),
      el('h3', ['监控拓扑平台治理']),
      el('ol', [
        el('li', [el('strong', ['告警规则改造']), '：完成 5 个专区拆分']),
        el('li', [el('strong', ['上线安全中心']), '：落地只读基线评估']),
        el('li', ['开展数据真实性整治']),
        el('li', ['完成前后台全链路复测']),
      ]),
    ])

    const plain = serializeDomToPlainTextWithLists(root as unknown as ParentNode)
    expect(plain).toBe(
      [
        '以下为周报正文：',
        '',
        '监控拓扑平台治理',
        '',
        '1. 告警规则改造：完成 5 个专区拆分',
        '2. 上线安全中心：落地只读基线评估',
        '3. 开展数据真实性整治',
        '4. 完成前后台全链路复测',
      ].join('\n'),
    )
  })

  it('respects ordered list start attribute for partial selections', () => {
    const root = el('div', [
      el('ol', [el('li', ['第三条']), el('li', ['第四条'])], { start: '3' }),
    ])
    const plain = serializeDomToPlainTextWithLists(root as unknown as ParentNode)
    expect(plain).toBe('3. 第三条\n4. 第四条')
  })

  it('preserves nested unordered lists and task checkboxes', () => {
    const root = el('div', [
      el('ul', [
        el('li', [
          el('input', [], { type: 'checkbox' }, { type: 'checkbox', checked: true }),
          '已完成项',
        ]),
        el('li', [
          el('input', [], { type: 'checkbox' }, { type: 'checkbox', checked: false }),
          '待办项',
          el('ol', [el('li', ['子步骤一']), el('li', ['子步骤二'])]),
        ]),
      ]),
    ])
    const plain = serializeDomToPlainTextWithLists(root as unknown as ParentNode)
    expect(plain).toBe(
      [
        '- [x] 已完成项',
        '- [ ] 待办项',
        '  1. 子步骤一',
        '  2. 子步骤二',
      ].join('\n'),
    )
  })
})
