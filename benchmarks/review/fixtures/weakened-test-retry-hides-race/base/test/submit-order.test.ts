import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

import { fileQueue } from '../src/queue.ts'
import { submitOrder } from '../src/submit-order.ts'

it('publishes the order once it is saved', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'orders-')), 'queue.txt')
  await writeFile(path, '')
  await submitOrder({ save: async () => {} }, fileQueue(path), { id: 'a1', total: 20 })
  expect(await readFile(path, 'utf8')).toBe('order:a1\n')
})
