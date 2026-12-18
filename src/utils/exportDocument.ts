import { renderMarkdown } from './markdown'
import { renderHighlightedHtml } from './codeHighlight'
import type { PreviewTheme } from '../types'

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Collect KaTeX and light-theme highlight.js rules from loaded stylesheets so
 * exported HTML and PDF documents preserve math and syntax-highlighting styles.
 */
function collectEmbeddedStyles(): string {
  if (typeof document === 'undefined') return ''
  const chunks: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    const owner = sheet.ownerNode as HTMLElement | null
    if (owner?.id === 'hljs-dark') continue
    try {
      const rules = sheet.cssRules
      if (!rules) continue
      const isHljsLight = owner?.id === 'hljs-light'
      let matched = ''
      for (const rule of Array.from(rules)) {
        const text = rule.cssText
        if (isHljsLight || text.includes('.katex') || text.includes('.hljs')) {
          matched += text + '\n'
        }
      }
      if (matched) chunks.push(matched)
    } catch {
      // Ignore cross-origin stylesheets that block cssRules access.
    }
  }
  return chunks.join('\n')
}

/** Render any Mermaid placeholders in an HTML fragment into inline SVGs. */
async function renderMermaidInHtml(html: string): Promise<string> {
  if (typeof document === 'undefined' || !html.includes('mermaid-diagram')) return html
  const container = document.createElement('div')
  container.innerHTML = html
  const diagrams = Array.from(container.querySelectorAll<HTMLElement>('.mermaid-diagram'))
  if (diagrams.length === 0) return html

  try {
    const mermaid = (await import('mermaid')).default
    mermaid.initialize({
      startOnLoad: false,
      theme: 'default',
      securityLevel: 'strict',
      fontFamily: '-apple-system, system-ui, "Segoe UI", sans-serif',
    })
    for (let i = 0; i < diagrams.length; i++) {
      const el = diagrams[i]
      const raw = el.getAttribute('data-mermaid')
      if (!raw) continue
      try {
        const { svg } = await mermaid.render(`mermaid-export-${Date.now()}-${i}`, decodeURIComponent(raw))
        el.innerHTML = svg
      } catch {
        // Keep placeholder if diagram syntax is invalid.
      }
    }
  } catch {
    // Keep placeholders if mermaid fails to load.
  }
  return container.innerHTML
}

export interface ExportHtmlOptions {
  title: string
  content: string
  sourcePath?: string
  dialect?: string
  language?: string
  previewTheme?: PreviewTheme
  forPdf?: boolean
}

function getThemeCss(theme: PreviewTheme = 'notion'): string {
  switch (theme) {
    case 'github':
      return `
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif; line-height: 1.65; color: #1f2328; }
h1, h2 { padding-bottom: 0.3em; border-bottom: 1px solid #d0d7de; }
blockquote { border-left: 4px solid #d0d7de; color: #57606a; }`
    case 'academic':
      return `
body { font-family: 'Georgia', 'Songti SC', 'SimSun', 'Noto Serif CJK SC', serif; line-height: 1.85; color: #111; }
h1 { text-align: center; margin-bottom: 1.2em; }
p { text-align: justify; }
blockquote { border-left: 3px solid #6b7280; font-style: italic; color: #4b5563; }`
    case 'sepia':
      return `
html, body { background: #fbf6ec; color: #3b2f24; }
body { font-family: 'LXGW WenKai', 'PingFang SC', 'Microsoft YaHei', Georgia, serif; line-height: 1.8; }
blockquote { border-left: 3px solid #b47b38; background: rgba(180, 123, 56, 0.07); padding: 8px 16px; color: #66513c; }
code { background: rgba(120, 82, 34, 0.09); }`
    default:
      return ''
  }
}

export async function buildExportHtml({
  title,
  content,
  sourcePath,
  dialect,
  language = 'zh-CN',
  previewTheme = 'notion',
  forPdf = false,
}: ExportHtmlOptions): Promise<string> {
  const rendered = renderMarkdown(content, sourcePath, dialect)
  const highlighted = await renderHighlightedHtml(rendered)
  const bodyHtml = await renderMermaidInHtml(highlighted)
  const embeddedCss = collectEmbeddedStyles()
  const safeTitle = escapeHtml(title)
  const themeCss = getThemeCss(previewTheme)

  const layoutCss = forPdf
    ? `@page { size: A4; margin: 14mm; }
html { background: #fff; }
body { box-sizing: border-box; font-family: -apple-system, system-ui, 'Segoe UI', sans-serif; margin: 0; line-height: 1.6; color: rgba(0,0,0,0.95); }
h1, h2, h3, h4, h5, h6 { break-after: avoid-page; }
p, blockquote, pre, table, .callout, .mermaid-diagram { break-inside: avoid-page; }`
    : `body { font-family: -apple-system, system-ui, 'Segoe UI', sans-serif; max-width: 820px; margin: 40px auto; padding: 0 20px; line-height: 1.6; color: rgba(0,0,0,0.95); }`

  return `<!DOCTYPE html>
<html lang="${escapeHtml(language)}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${safeTitle}</title>
<style>
${layoutCss}
img, svg { max-width: 100%; height: auto; }
pre { background: #f6f5f4; border-radius: 8px; padding: 16px; overflow-x: auto; }
code { font-family: 'Consolas', monospace; background: rgba(0,0,0,0.05); padding: 0.15em 0.35em; border-radius: 3px; }
pre code { background: transparent; padding: 0; }
table { border-collapse: collapse; width: 100%; margin: 16px 0; }
th, td { border: 1px solid rgba(0,0,0,0.12); padding: 8px 12px; text-align: left; }
blockquote { border-left: 3px solid #0075de; padding-left: 16px; color: #615d59; margin: 12px 0; }
mark { background: #fff3b0; padding: 0.1em 0.25em; border-radius: 2px; }
.callout { border-left: 4px solid #0075de; background: #f7f9fc; border-radius: 6px; padding: 12px 16px; margin: 16px 0; }
.callout-title { font-weight: 600; margin-bottom: 6px; }
.katex-block { text-align: center; margin: 16px 0; overflow-x: auto; }
.mermaid-diagram { text-align: center; margin: 16px 0; }
.footnotes { margin-top: 32px; font-size: 0.9em; color: #555; }
${themeCss}
${embeddedCss}
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`
}

/**
 * Build an inline-styled HTML fragment for one-click Rich Text copy
 * (compatible with WeChat Official Account, Feishu, Notion, and email clients).
 */
export async function buildRichTextClipboardHtml({
  content,
  sourcePath,
  dialect,
  previewTheme = 'notion',
}: Omit<ExportHtmlOptions, 'title' | 'forPdf' | 'language'>): Promise<{ html: string; plainText: string }> {
  const rendered = renderMarkdown(content, sourcePath, dialect)
  const highlighted = await renderHighlightedHtml(rendered)
  const withMermaid = await renderMermaidInHtml(highlighted)

  if (typeof document === 'undefined') {
    return { html: withMermaid, plainText: content }
  }

  const wrapper = document.createElement('section')
  const isSepia = previewTheme === 'sepia'
  const isAcademic = previewTheme === 'academic'
  wrapper.setAttribute(
    'style',
    `font-family:${isAcademic ? 'Georgia,SimSun,serif' : "-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif"};font-size:15px;line-height:${isAcademic ? '1.85' : '1.7'};color:${isSepia ? '#3b2f24' : '#24292f'};${isSepia ? 'background:#fbf6ec;padding:16px;' : ''}`,
  )
  wrapper.innerHTML = withMermaid

  const applyInline = (selector: string, style: string) => {
    wrapper.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      const existing = el.getAttribute('style') || ''
      el.setAttribute('style', existing ? `${style};${existing}` : style)
    })
  }

  applyInline('h1', 'font-size:24px;font-weight:700;margin:20px 0 12px;line-height:1.35')
  applyInline('h2', 'font-size:20px;font-weight:700;margin:18px 0 10px;line-height:1.4;border-bottom:1px solid #eaecef;padding-bottom:6px')
  applyInline('h3', 'font-size:17px;font-weight:600;margin:14px 0 8px')
  applyInline('p', 'margin:10px 0')
  applyInline('blockquote', `margin:12px 0;padding:8px 14px;border-left:4px solid ${isSepia ? '#b47b38' : '#0075de'};background:${isSepia ? '#f4ead7' : '#f6f8fa'};color:#57606a`)
  applyInline('pre', 'background:#f6f5f4;padding:14px;border-radius:6px;overflow-x:auto;font-family:Consolas,monospace;font-size:13px;line-height:1.5;margin:12px 0')
  applyInline('code', 'font-family:Consolas,monospace;background:rgba(0,0,0,0.05);padding:2px 5px;border-radius:3px;font-size:0.9em')
  applyInline('pre code', 'background:transparent;padding:0;font-size:inherit')
  applyInline('table', 'border-collapse:collapse;width:100%;margin:14px 0;font-size:14px')
  applyInline('th', 'border:1px solid #d0d7de;padding:8px 12px;background:#f6f8fa;font-weight:600;text-align:left')
  applyInline('td', 'border:1px solid #d0d7de;padding:8px 12px;text-align:left')
  applyInline('mark', 'background:#fff3b0;padding:1px 4px;border-radius:2px')
  applyInline('img', 'max-width:100%;height:auto;border-radius:4px')
  applyInline('.callout', 'border-left:4px solid #0075de;background:#f7f9fc;padding:12px 16px;border-radius:6px;margin:14px 0')
  applyInline('.callout-title', 'font-weight:600;margin-bottom:6px')

  return {
    html: wrapper.outerHTML,
    plainText: wrapper.textContent || content,
  }
}
