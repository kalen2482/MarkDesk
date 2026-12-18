export type LineEnding = 'LF' | 'CRLF' | 'CR'

/** Detect the predominant line ending used in a text document. */
export function detectLineEnding(content: string): LineEnding {
  if (content.includes('\r\n')) return 'CRLF'
  if (content.includes('\r')) return 'CR'
  return 'LF'
}

/** Convert all line endings in a document to the requested target format. */
export function normalizeLineEnding(content: string, target: LineEnding): string {
  const lf = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (target === 'CRLF') return lf.replace(/\n/g, '\r\n')
  if (target === 'CR') return lf.replace(/\n/g, '\r')
  return lf
}
