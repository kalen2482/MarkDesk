import { describe, expect, it } from 'vitest'
import { extractHeadings } from './markdown'

describe('markdown heading & fence extraction', () => {
  it('ignores headings inside both backtick and tilde fenced code blocks', () => {
    const md = [
      '# Real Top',
      '```bash',
      '# Fake inside backticks',
      '```',
      '~~~python',
      '# Fake inside tildes',
      '~~~',
      '## Real Second',
    ].join('\n')
    const headings = extractHeadings(md)
    expect(headings.map((h) => h.text)).toEqual(['Real Top', 'Real Second'])
  })
})
