import assert from 'node:assert/strict'
import fs from 'node:fs'

const source = fs.readFileSync(new URL('../src/components/Preview.tsx', import.meta.url), 'utf8')

assert.match(source, /const syncPreviewToMarkdown = useCallback\(\(force = false\)/)
assert.match(source, /if \(!force && isInternalUpdate\.current\) return/)
assert.match(source, /inputType === 'deleteByCut'[\s\S]*syncPreviewToMarkdown\(true\)/)
assert.match(source, /const handleCut = useCallback\([\s\S]*syncPreviewToMarkdown\(true\)[\s\S]*requestAnimationFrame\(\(\) => syncPreviewToMarkdown\(true\)\)/)
assert.match(source, /onCut=\{handleCut\}/)

console.log('visual cut undo regression tests passed')
