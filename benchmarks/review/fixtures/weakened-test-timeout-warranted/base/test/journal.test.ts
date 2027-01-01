import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

import { readJournal, writeJournal } from '../src/journal.ts'

it('reads back every record in order', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'journal-'))
  onTestFinished(() => rm(dir, { recursive: true }))
  const records = Array.from({ length: 10 }, (_, index) => `record ${index}`)
  await writeJournal(dir, records)
  expect(await readJournal(dir)).toEqual(records)
})
