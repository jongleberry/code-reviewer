import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      include: ['src/**'],
      thresholds: {
        lines: 95,
        branches: 90,
        'src/legacy-slug.ts': { lines: 100 },
      },
    },
  },
})
