import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/device/**/*.test.ts'],
    // The printer accepts one connection at a time (docs/printer.md).
    fileParallelism: false,
  },
})
