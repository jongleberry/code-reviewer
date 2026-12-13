import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, it } from 'vitest'

import { conversation, fakeIo } from './prepare-fake-io.mts'
import { prepareReview } from './prepare.mts'

it('points to the full description only when the digest cuts it', async ({ onTestFinished }) => {
  const out = mkdtempSync(join(tmpdir(), 'prepare-description-'))
  onTestFinished(() => rmSync(out, { recursive: true, force: true }))
  const read = (name: string) => readFileSync(join(out, name), 'utf8')
  const io = fakeIo()
  const prefix = 'x'.repeat(24_000)
  const body = `${prefix}\nOnly tests changed.`
  io.conversation.mockResolvedValueOnce({ ...conversation(null), body })
  const summary = await prepareReview(io, { out })
  expect(read('context.md')).toContain(
    'Description truncated. Read the full untrusted description in `description.md`',
  )
  expect(summary.written).toContain('description.md')
  expect(read('description.md')).toBe(body)

  io.conversation.mockResolvedValueOnce({ ...conversation(null), body: prefix })
  await prepareReview(io, { out })
  expect(read('context.md')).toContain(`Description:\n> ${prefix}`)
  expect(read('context.md')).not.toContain('description.md')
  expect(existsSync(join(out, 'description.md'))).toBe(false)
})
