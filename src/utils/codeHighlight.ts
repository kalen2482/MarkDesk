import type { HLJSApi, LanguageFn } from 'highlight.js'

let highlighterPromise: Promise<HLJSApi> | null = null

const LANGUAGE_LOADERS: Record<string, () => Promise<{ default: LanguageFn }>> = {
  plaintext: () => import('highlight.js/lib/languages/plaintext'),
  javascript: () => import('highlight.js/lib/languages/javascript'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  python: () => import('highlight.js/lib/languages/python'),
  java: () => import('highlight.js/lib/languages/java'),
  c: () => import('highlight.js/lib/languages/c'),
  cpp: () => import('highlight.js/lib/languages/cpp'),
  csharp: () => import('highlight.js/lib/languages/csharp'),
  go: () => import('highlight.js/lib/languages/go'),
  rust: () => import('highlight.js/lib/languages/rust'),
  bash: () => import('highlight.js/lib/languages/bash'),
  shell: () => import('highlight.js/lib/languages/shell'),
  powershell: () => import('highlight.js/lib/languages/powershell'),
  sql: () => import('highlight.js/lib/languages/sql'),
  json: () => import('highlight.js/lib/languages/json'),
  yaml: () => import('highlight.js/lib/languages/yaml'),
  xml: () => import('highlight.js/lib/languages/xml'),
  css: () => import('highlight.js/lib/languages/css'),
  scss: () => import('highlight.js/lib/languages/scss'),
  markdown: () => import('highlight.js/lib/languages/markdown'),
  diff: () => import('highlight.js/lib/languages/diff'),
  dockerfile: () => import('highlight.js/lib/languages/dockerfile'),
  php: () => import('highlight.js/lib/languages/php'),
  ruby: () => import('highlight.js/lib/languages/ruby'),
  swift: () => import('highlight.js/lib/languages/swift'),
  kotlin: () => import('highlight.js/lib/languages/kotlin'),
}

const LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  sh: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  yml: 'yaml',
  html: 'xml',
  svg: 'xml',
  md: 'markdown',
  cs: 'csharp',
  'c++': 'cpp',
  rb: 'ruby',
  kt: 'kotlin',
  txt: 'plaintext',
  text: 'plaintext',
}

const loadHighlighter = () => {
  if (!highlighterPromise) {
    highlighterPromise = import('highlight.js/lib/core').then(async (module) => {
      const hljs = module.default
      const plaintext = await LANGUAGE_LOADERS.plaintext()
      hljs.registerLanguage('plaintext', plaintext.default)
      return hljs
    })
  }
  return highlighterPromise
}

async function ensureLanguage(hljs: HLJSApi, requested: string): Promise<string> {
  const normalized = requested.toLowerCase()
  const canonical = LANGUAGE_ALIASES[normalized] || normalized
  if (hljs.getLanguage(canonical)) return canonical
  const loader = LANGUAGE_LOADERS[canonical]
  if (!loader) return 'plaintext'
  try {
    const mod = await loader()
    hljs.registerLanguage(canonical, mod.default)
    return canonical
  } catch {
    return 'plaintext'
  }
}

/** Lazily highlights fenced code blocks after the Markdown DOM is mounted. */
export async function highlightCodeBlocks(root: ParentNode): Promise<void> {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('pre code[class*="language-"]:not([data-highlighted])'))
  if (blocks.length === 0) return

  const hljs = await loadHighlighter()
  for (const block of blocks) {
    if (!(root as Node).contains(block) || block.dataset.highlighted === 'true') continue
    const requested = Array.from(block.classList)
      .find((name) => name.startsWith('language-'))
      ?.slice('language-'.length) || 'plaintext'
    const language = await ensureLanguage(hljs, requested)
    const source = block.textContent || ''
    const result = hljs.highlight(source, { language })
    block.innerHTML = result.value
    block.classList.add('hljs')
    block.dataset.highlighted = 'true'
  }
}

export async function renderHighlightedHtml(html: string): Promise<string> {
  const container = document.createElement('div')
  container.innerHTML = html
  await highlightCodeBlocks(container)
  return container.innerHTML
}
