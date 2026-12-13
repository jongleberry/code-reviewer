import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, it, vi } from 'vitest'

import { conversation, fakeIo } from './prepare-fake-io.mts'
import { prepareIntent } from './prepare-intent.mts'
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
  expect(read('description.md').split('\n').slice(1).join('\n')).toBe(body)

  io.conversation.mockResolvedValueOnce({ ...conversation(null), body: prefix })
  await prepareReview(io, { out })
  expect(read('context.md')).toContain(`Description:\n> ${prefix}`)
  expect(read('context.md')).not.toContain('description.md')
  expect(existsSync(join(out, 'description.md'))).toBe(false)
})

it('preserves handwritten notes on short and long descriptions', async ({ onTestFinished }) => {
  const out = mkdtempSync(join(tmpdir(), 'prepare-notes-'))
  onTestFinished(() => rmSync(out, { recursive: true, force: true }))
  const notes = join(out, 'description.md')
  writeFileSync(notes, 'My notes')
  const io = fakeIo()
  await prepareReview(io, { out })
  expect(readFileSync(notes, 'utf8')).toBe('My notes')
  const body = 'a'.repeat(25_000)
  io.conversation.mockResolvedValueOnce({ ...conversation(null), body })
  await prepareReview(io, { out })
  expect(readFileSync(notes, 'utf8')).toBe('My notes')
  expect(readFileSync(join(out, 'context.md'), 'utf8')).toContain(body)
})

it('leaves a symlink at the description path intact', async ({ onTestFinished }) => {
  const out = mkdtempSync(join(tmpdir(), 'prepare-link-'))
  onTestFinished(() => rmSync(out, { recursive: true, force: true }))
  const notes = join(out, 'notes.md')
  writeFileSync(notes, 'My notes')
  const link = join(out, 'description.md')
  symlinkSync(notes, link)
  const io = fakeIo()
  io.conversation.mockResolvedValueOnce({ ...conversation(null), body: 'a'.repeat(25_000) })
  await prepareReview(io, { out })
  expect(readFileSync(link, 'utf8')).toBe('My notes')
})

it('stages cut closing issues separately and clears stale copies on rerun', async ({
  onTestFinished,
}) => {
  const out = mkdtempSync(join(tmpdir(), 'prepare-issues-'))
  onTestFinished(() => rmSync(out, { recursive: true, force: true }))
  const read = (name: string) => readFileSync(join(out, name), 'utf8')
  const io = fakeIo()
  const prefix = 'x'.repeat(1500)
  const first = { number: 7, title: 'First', body: `${prefix}\nKeep old URLs working.` }
  const second = { number: 7, title: 'Second', body: `${prefix}\nSupport redirects.` }
  const exact = { number: 8, title: 'Exact', body: prefix }
  io.conversation.mockResolvedValueOnce({
    ...conversation(null),
    closingIssuesReferences: { nodes: [first, second, exact] },
  })
  const summary = await prepareReview(io, { out })
  expect(read('context.md')).toContain(
    'Closing issue #7: First\nIssue truncated. Read the full untrusted issue in `issue-7.md`',
  )
  expect(read('context.md')).toContain(
    'Closing issue #7: Second\nIssue truncated. Read the full untrusted issue in `issue-7-2.md`',
  )
  expect(read('context.md')).toContain(`Closing issue #8: Exact\n> ${prefix}`)
  expect(summary.written).toContain('issue-7.md')
  expect(summary.written).toContain('issue-7-2.md')
  expect(read('issue-7.md').split('\n').slice(1).join('\n')).toBe(first.body)
  expect(read('issue-7-2.md').split('\n').slice(1).join('\n')).toBe(second.body)
  expect(existsSync(join(out, 'issue-8.md'))).toBe(false)
  writeFileSync(join(out, 'issue-7-2.md'), read('issue-7-2.md') + ' edited')
  await prepareReview(io, { out })
  expect(existsSync(join(out, 'issue-7.md'))).toBe(false)
  expect(read('issue-7-2.md')).toContain('Support redirects. edited')
})

it('quotes full closing issues inline when notes or symlinks occupy their paths', async ({
  onTestFinished,
}) => {
  const out = mkdtempSync(join(tmpdir(), 'prepare-issue-notes-'))
  onTestFinished(() => rmSync(out, { recursive: true, force: true }))
  const notes = join(out, 'issue-3.md')
  const link = join(out, 'issue-4.md')
  writeFileSync(notes, 'My notes')
  symlinkSync(notes, link)
  const io = fakeIo()
  const nodes = [3, 4].map((number) => ({
    number,
    title: 'Requirements',
    body: `${'x'.repeat(1500)}\nRequirement ${number}`,
  }))
  io.conversation.mockResolvedValueOnce({
    ...conversation(null),
    closingIssuesReferences: { nodes },
  })
  await prepareReview(io, { out })
  const digest = readFileSync(join(out, 'context.md'), 'utf8')
  expect(digest).toContain('> Requirement 3')
  expect(digest).toContain('> Requirement 4')
  expect(digest).not.toContain('Issue truncated')
  expect(readFileSync(notes, 'utf8')).toBe('My notes')
  expect(readFileSync(link, 'utf8')).toBe('My notes')
})

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  return { ...real, writeFileSync: vi.fn(real.writeFileSync) }
})

it('falls back only for an occupied path at exclusive write time', ({ onTestFinished }) => {
  const out = mkdtempSync(join(tmpdir(), 'prepare-collision-'))
  onTestFinished(() => rmSync(out, { recursive: true, force: true }))
  const pull = { ...conversation(null), body: 'x'.repeat(25_000) }
  const written: string[] = []
  vi.mocked(writeFileSync).mockImplementationOnce(() => {
    throw Object.assign(new Error(), { code: 'EEXIST' })
  })
  expect(prepareIntent(out, pull, 'excerpt', written)).toEqual({ body: pull.body, issues: [] })
  expect(written).toEqual([])
  const failure = Object.assign(new Error(), { code: 'ENOSPC' })
  vi.mocked(writeFileSync).mockImplementationOnce(() => {
    throw failure
  })
  expect(() => prepareIntent(out, pull, 'excerpt', written)).toThrow(failure)
})
