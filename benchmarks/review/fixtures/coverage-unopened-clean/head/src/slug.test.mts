import { strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { slugify } from './slug.mts'

test('accents are dropped, not turned into separators', () => {
  strictEqual(slugify('Crème brûlée'), 'creme-brulee')
})

test('runs of other characters become one separator', () => {
  strictEqual(slugify('  Hello,   World!  '), 'hello-world')
})
