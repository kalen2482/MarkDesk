import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

const rootDir = path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))

async function loadTs(relPath, transform) {
  let source = fs.readFileSync(path.join(rootDir, relPath), 'utf8')
  if (transform) source = transform(source)
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
}

const editorInputJs = ts.transpileModule(
  fs.readFileSync(path.join(rootDir, 'src/utils/editorInput.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } },
).outputText
const editorInputUrl = `data:text/javascript;base64,${Buffer.from(editorInputJs).toString('base64')}`

const markdownMod = await loadTs('src/utils/markdown.ts', (src) =>
  src
    .replace(`import { marked } from 'marked'`, `import { marked } from '${pathToFileURL(path.join(rootDir, 'node_modules/marked/lib/marked.esm.js')).href}'`)
    .replace(`import { gfmHeadingId } from 'marked-gfm-heading-id'`, `import { gfmHeadingId } from '${pathToFileURL(path.join(rootDir, 'node_modules/marked-gfm-heading-id/src/index.js')).href}'`)
    .replace(`import DOMPurify from 'dompurify'`, `const DOMPurify = { sanitize: (h) => h }`)
    .replace(`import katex from 'katex'`, `import katex from '${pathToFileURL(path.join(rootDir, 'node_modules/katex/dist/katex.mjs')).href}'`)
    .replace(`import { protectIncompleteSetextUnderline } from './editorInput'`, `import { protectIncompleteSetextUnderline } from '${editorInputUrl}'`),
)

test('fenced and inline code blocks are untouched by math, highlight, TOC, and Setext preprocessors', () => {
  const md = '```js\nconst a = "$100 + $200"\nconst b = a == b == c\n// [TOC]\n--\n```\n\nInline `$x$ ==y==` ok.'
  const html = markdownMod.renderMarkdown(md)
  assert.ok(!html.includes('katex-inline'))
  assert.ok(!html.includes('<mark>'))
  assert.ok(!html.includes('md-toc-wrapper'))
  assert.ok(!html.includes('\\--'))
})

test('currency text is not misparsed as inline KaTeX while valid inline math still renders', () => {
  const currency = markdownMod.renderMarkdown('Price is $5 and $10 today.')
  assert.ok(!currency.includes('katex-inline'))
  const math = markdownMod.renderMarkdown('Formula $E = mc^2$ and $x$ work.')
  assert.ok(math.includes('katex-inline'))
})

test('highlight with $& does not leak internal placeholder tokens', () => {
  const html = markdownMod.renderMarkdown('Test ==price $& here== end')
  assert.ok(!html.includes('MDPHX'))
  assert.ok(html.includes('<mark>price $& here</mark>'))
})

test('[TOC] builds a nested heading tree instead of a flat list', () => {
  const html = markdownMod.renderMarkdown('[TOC]\n\n# H1\n\n## H2\n\n### H3')
  const ulCount = (html.match(/<ul class="toc-list"/g) || []).length
  assert.ok(ulCount >= 3, `Expected >= 3 nested ul elements, got ${ulCount}`)
})

test('htmlToMarkdown uses callback replacements so $$ and $& are preserved verbatim', () => {
  const h2m = fs.readFileSync(path.join(rootDir, 'src/utils/htmlToMarkdown.ts'), 'utf8')
  assert.match(h2m, /KATEXBLOCKPLACEHOLDER\$\{i\}END`,\s*\(\)\s*=>\s*md\)/)
  assert.match(h2m, /MARKDESKPASTEPLACEHOLDER\$\{i\}END`,\s*\(\)\s*=>\s*md\)/)
})

test('richTextActions avoids Electron-unsupported window.prompt()', () => {
  const rt = fs.readFileSync(path.join(rootDir, 'src/utils/richTextActions.ts'), 'utf8')
  assert.ok(!/\bprompt\s*\(/.test(rt), 'richTextActions.ts must not call window.prompt()')
})

test('Editor checks task-list continuation before unordered list and unindents from lineStart', () => {
  const editor = fs.readFileSync(path.join(rootDir, 'src/components/Editor.tsx'), 'utf8')
  const tlIdx = editor.indexOf('const tlMatch')
  const ulIdx = editor.indexOf('const ulMatch')
  assert.ok(tlIdx > 0 && ulIdx > 0 && tlIdx < ulIdx, 'tlMatch must precede ulMatch')
  assert.match(editor, /const lineStart = start - currentLine\.length/)
})
