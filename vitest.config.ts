import { defineConfig } from 'vitest/config'

// Normalize Windows drive letter casing so Vitest 4 worker config lookup stays
// consistent whether invoked from `d:\...` or `D:\...`.
const normalizedRoot = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase())

export default defineConfig({
  root: normalizedRoot,
  test: {
    include: ['src/**/*.test.ts'],
  },
})
