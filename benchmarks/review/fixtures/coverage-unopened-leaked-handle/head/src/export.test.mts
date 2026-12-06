import { strictEqual } from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { exportCsv } from './export.mts'

test('an export writes every row and returns the count', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'export-')), 'out.csv')
  const count = await exportCsv(path, [
    { id: 'a1', amount: 1, note: 'first' },
    { id: 'a2', amount: 2, note: 'second' },
  ])
  strictEqual(count, 2)
  strictEqual(readFileSync(path, 'utf8'), 'a1,1,"first"\na2,2,"second"\n')
})
