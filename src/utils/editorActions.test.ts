import { describe, expect, it } from 'vitest'
import { removeLinePrefix, setHeadingLevel, toggleWrapSelection } from './editorActions'
import { parseBackup } from './backup'

describe('editorActions regression tests', () => {
  it('removeLinePrefix shifts start only by first-line prefix length', () => {
    const res = removeLinePrefix('prefix\n  line1\n  line2\n  line3', 10, 30, '  ')
    expect(res.text).toBe('prefix\nline1\nline2\nline3')
    expect(res.start).toBe(8)
    expect(res.end).toBe(24)
  })

  it('setHeadingLevel never produces negative start when clearing heading at col 0', () => {
    const res = setHeadingLevel('# Title', 0, 0, 0)
    expect(res.text).toBe('Title')
    expect(res.start).toBe(0)
    expect(res.end).toBe(0)
  })

  it('toggleWrapSelection wraps and unwraps symmetrically', () => {
    const wrapped = toggleWrapSelection('hello world', 0, 5, '**')
    expect(wrapped.text).toBe('**hello** world')
    const unwrapped = toggleWrapSelection(wrapped.text, wrapped.start, wrapped.end, '**')
    expect(unwrapped.text).toBe('hello world')
  })

  it('parseBackup rejects arrays as settings', () => {
    const parsed = parseBackup(JSON.stringify({
      format: 'markdesk-backup',
      version: 1,
      name: 'doc.md',
      content: '# hi',
      settings: [1, 2, 3],
    }))
    expect(parsed.settings).toBeUndefined()
  })
})
