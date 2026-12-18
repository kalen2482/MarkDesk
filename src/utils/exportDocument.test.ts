import { describe, expect, it } from 'vitest'
import { escapeHtml } from './exportDocument'
import { resolveLocalImageUrl } from './markdown'

describe('exportDocument & cross-platform local image resolution', () => {
  it('escapes HTML special characters in document titles', () => {
    expect(escapeHtml('<script>"a" & \'b\'</script>')).toBe('&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;')
  })

  it('resolves relative and absolute Windows image paths', () => {
    expect(resolveLocalImageUrl('./assets/pic.png', 'D:\\notes\\doc.md')).toBe('file:///D:/notes/assets/pic.png')
    expect(resolveLocalImageUrl('../shared/pic.png', 'D:\\notes\\sub\\doc.md')).toBe('file:///D:/notes/shared/pic.png')
    expect(resolveLocalImageUrl('C:\\img\\hero.png', 'D:\\notes\\doc.md')).toBe('file:///C:/img/hero.png')
  })

  it('resolves relative and absolute POSIX image paths', () => {
    expect(resolveLocalImageUrl('./assets/pic.png', '/Users/alice/notes/doc.md')).toBe('file:///Users/alice/notes/assets/pic.png')
    expect(resolveLocalImageUrl('../img/a.png', '/Users/alice/notes/sub/doc.md')).toBe('file:///Users/alice/notes/img/a.png')
    expect(resolveLocalImageUrl('/var/tmp/a.png', '/Users/alice/notes/doc.md')).toBe('file:///var/tmp/a.png')
  })

  it('leaves remote, data, and hash URLs untouched', () => {
    expect(resolveLocalImageUrl('https://example.com/a.png', 'D:\\notes\\doc.md')).toBe('https://example.com/a.png')
    expect(resolveLocalImageUrl('data:image/png;base64,AAA', 'D:\\notes\\doc.md')).toBe('data:image/png;base64,AAA')
    expect(resolveLocalImageUrl('#section', 'D:\\notes\\doc.md')).toBe('#section')
  })
})
