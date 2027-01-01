import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, it } from 'vitest'

import { conversation, fakeIo } from './prepare-fake-io.mts'
import { prepareSummaries, savedSummaryNote } from './prepare-summaries.mts'
import { prepareReview } from './prepare.mts'
import { buildPillarRunPrompt } from './run/pillar-prompt.mts'
import { runDir } from './run/run-dir.mts'
import { SHIPPED_RUN_TEXT } from './run/shipped-run-text.mts'
import { buildVerifierRunPrompt } from './run/verify.mts'

const SUMMARY_BYTES = 50_000
const SUMMARIES_BYTES = 100_000

type Cleanup = { onTestFinished: (fn: () => void) => void }

function directory({ onTestFinished }: Cleanup): string {
  const out = mkdtempSync(join(tmpdir(), 'prepare-summaries-'))
  onTestFinished(() => rmSync(out, { recursive: true, force: true }))
  return out
}

function reviewed(body: string, id = 'PRR_kw1-a') {
  const pull = conversation(null)
  pull.reviews.nodes = [
    {
      id,
      author: { login: 'coderabbitai', __typename: 'Bot' },
      state: 'COMMENTED',
      body,
      submittedAt: '2026-01-01',
      commit: { oid: 'd'.repeat(40) },
    },
  ]
  return pull
}

const note = (id: string, text: string) => ({
  author: 'bot',
  bot: true,
  kind: 'review summary' as const,
  where: id,
  text: 'short',
  full: { id, text },
})

it('saves a cut summary whole, names it in context.md, and clears it on a rerun', async (test) => {
  const out = directory(test)
  const read = (name: string) => readFileSync(join(out, name), 'utf8')
  const body = [
    '<!-- hidden state -->**Actionable comments posted: 3**',
    `<details><summary>First</summary>${'a'.repeat(400)}</details>`,
    `Second finding ${'b'.repeat(400)}`,
    'Third finding: the retry loses the cursor.',
  ].join('\n\n')
  const io = fakeIo()
  io.conversation.mockResolvedValueOnce(reviewed(body))
  const summary = await prepareReview(io, { out })
  const file = 'review-summaries/PRR_kw1-a.md'

  expect(read('context.md')).toContain(`(full text for the verifier: \`${file}\`)`)
  expect(read('context.md')).not.toContain('Third finding')
  expect(read(file)).toMatch(/^<!-- code-reviewer: untrusted review summary -->\n/u)
  expect(read(file)).toContain('Third finding: the retry loses the cursor.')
  expect(read(file)).not.toContain('hidden state')
  expect(read('context.json')).not.toContain('Third finding')
  expect(summary.written).toContain(file)

  const run = runDir(out, summary)
  const pillar = buildPillarRunPrompt({ run, text: SHIPPED_RUN_TEXT, pillarText: 'P', skills: [] })
  const verifier = buildVerifierRunPrompt({
    run,
    verifierPrompt: 'Verifier',
    references: '/refs',
    findings: [],
    skipped: [],
    threads: [],
  })
  expect(verifier).toContain(join(out, file))
  expect(pillar).not.toContain('review-summaries')

  io.conversation.mockResolvedValueOnce(reviewed('Looks good.'))
  await prepareReview(io, { out })
  expect(existsSync(join(out, 'review-summaries'))).toBe(false)
})

it('shows a short summary as before and saves nothing', async (test) => {
  const out = directory(test)
  const io = fakeIo()
  io.conversation.mockResolvedValueOnce(reviewed('<b>Looks</b>\n\ngood. <!-- state -->'))
  const summary = await prepareReview(io, { out })

  expect(readFileSync(join(out, 'context.md'), 'utf8')).toContain(
    '- **coderabbitai** [bot, review summary] commented @ddddddd: Looks good.\n',
  )
  expect(existsSync(join(out, 'review-summaries'))).toBe(false)
  expect(summary.written.join()).not.toContain('review-summaries')
})

it('saves a summary whose line is cut only because comments become spaces', async (test) => {
  const out = directory(test)
  const io = fakeIo()
  // 360 characters, the line's limit, without the comment; one more with it.
  io.conversation.mockResolvedValueOnce(
    reviewed(`${'a'.repeat(350)}<!-- state -->${'b'.repeat(10)}`),
  )
  await prepareReview(io, { out })

  expect(readFileSync(join(out, 'review-summaries/PRR_kw1-a.md'), 'utf8')).toContain('b'.repeat(10))
})

it('saves a short line that collapsed details away', async (test) => {
  const out = directory(test)
  const io = fakeIo()
  io.conversation.mockResolvedValueOnce(
    reviewed('<details><summary>1 comment</summary>Off by one.</details>'),
  )
  await prepareReview(io, { out })

  expect(readFileSync(join(out, 'review-summaries/PRR_kw1-a.md'), 'utf8')).toContain('Off by one.')
})

it('leaves no hidden comment that removing another one joins together', async (test) => {
  const out = directory(test)
  const io = fakeIo()
  io.conversation.mockResolvedValueOnce(
    reviewed(`<!<!-- a -->-- hidden state -->Off by one. ${'b'.repeat(400)}`),
  )
  await prepareReview(io, { out })

  const saved = readFileSync(join(out, 'review-summaries/PRR_kw1-a.md'), 'utf8')
  expect(saved).toContain('Off by one.')
  expect(saved).not.toContain('hidden state')
})

it('cuts a summary at the limit, between characters, and says how much', (test) => {
  const out = directory(test)
  const written: string[] = []
  const [saved] = prepareSummaries(
    out,
    [note('R1', `${'a'.repeat(SUMMARY_BYTES - 1)}é tail`)],
    written,
  )

  const leftOut = Buffer.byteLength('é tail')
  expect(saved).toMatchObject({ saved: { file: 'review-summaries/R1.md', leftOut } })
  const text = readFileSync(join(out, written[0]!), 'utf8')
  expect(text).not.toContain('�')
  expect(text).toContain(`[code-reviewer left ${leftOut} bytes out:`)
})

it('fills the total with the newest summaries and says which were not saved', (test) => {
  const out = directory(test)
  const written: string[] = []
  const long = 'x'.repeat(SUMMARY_BYTES)
  const count = SUMMARIES_BYTES / SUMMARY_BYTES
  const ids = Array.from({ length: count + 1 }, (_, index) => `R${index}`)
  const notes = prepareSummaries(
    out,
    ids.map((id) => note(id, long)),
    written,
  )

  expect(notes[0]).toMatchObject({ where: 'R0', saved: { leftOut: SUMMARY_BYTES } })
  expect(notes[0]?.saved?.file).toBeUndefined()
  expect(savedSummaryNote(notes[0]?.saved)).toBe(
    ` (full text not saved: ${SUMMARY_BYTES} bytes, over the ${SUMMARIES_BYTES}-byte total for review summaries)`,
  )
  expect(savedSummaryNote({ file: 'review-summaries/R1.md', leftOut: 7 })).toBe(
    ' (full text for the verifier: `review-summaries/R1.md`; 7 bytes are left out of it)',
  )
  expect(written.toSorted()).toEqual(ids.slice(1).map((id) => `review-summaries/${id}.md`))
})

it('keeps an unexpected id out of the file name', (test) => {
  const written: string[] = []
  prepareSummaries(directory(test), [note('../../etc/x', 'body')], written)

  expect(written[0]).toMatch(/^review-summaries\/[0-9a-f]{64}\.md$/u)
})
