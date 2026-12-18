import { describe, expect, it } from 'vitest'
import { detectLineEnding, normalizeLineEnding } from './lineEnding'

describe('lineEnding utilities', () => {
  it('detects CRLF, CR, and defaults to LF', () => {
    expect(detectLineEnding('a\r\nb\r\n')).toBe('CRLF')
    expect(detectLineEnding('a\rb\r')).toBe('CR')
    expect(detectLineEnding('a\nb\n')).toBe('LF')
    expect(detectLineEnding('single line')).toBe('LF')
  })

  it('normalizes mixed line endings cleanly', () => {
    const mixed = 'a\r\nb\rc\n'
    expect(normalizeLineEnding(mixed, 'LF')).toBe('a\nb\nc\n')
    expect(normalizeLineEnding(mixed, 'CRLF')).toBe('a\r\nb\r\nc\r\n')
    expect(normalizeLineEnding(mixed, 'CR')).toBe('a\rb\rc\r')
  })
})
