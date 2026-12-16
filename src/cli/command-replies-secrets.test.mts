import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'

import {
  conversation,
  dropRoot,
  makeRoot,
  model,
  run,
  setup,
  VALUES,
} from './command-replies-fake-io.mts'

beforeEach(makeRoot)
afterEach(dropRoot)

it.each(['automatic', 'post hold', 'local login', 'resolved', 'both texts'])(
  'identifies a secret repeated from an earlier title (%s)',
  async (path) => {
    const token = 'ghp_' + 'x'.repeat(36)
    const pull = conversation({})
    const thread = pull.reviewThreads.nodes[0]!
    thread.isResolved = path === 'resolved'
    const first = thread.comments.nodes[0]!
    first.body = first.body.replace('Option removed', 'Option ' + token)
    const why = path === 'both texts' ? 'Changed ' + token : 'Changed'
    const fake = setup({
      pull,
      authMode: path === 'local login' ? 'gh' : 'app',
      answer: model([{ thread: 'T1', outcome: 'settled', why }]),
    })
    const result = await run(fake, path === 'post hold' ? { ...VALUES, post: 'hold' } : VALUES)
    expect(result.outcome).toBe('held')
    expect(result.reason).toContain('Possible secret')
    if (path === 'local login') expect(result.attention.join(' ')).not.toContain('gh login')
    if (path === 'post hold') expect(result.attention).toContain('--post hold')
    expect(JSON.stringify(result)).not.toContain(token)
    const file = readdirSync(fake.runDir).find((name) => name.startsWith('held-replies-'))!
    const saved = readFileSync(join(fake.runDir, file), 'utf8')
    expect(saved).not.toContain(token)
    const { matches } = JSON.parse(saved)
    expect(matches[0]).toEqual({
      source: 'review 1 body',
      text: expect.stringContaining('Option [REDACTED]'),
    })
    expect(matches).toHaveLength(path === 'both texts' ? 2 : 1)
    expect(fake.io.postReview).not.toHaveBeenCalled()
    expect(fake.reply).not.toHaveBeenCalled()
    expect(fake.graphql).not.toHaveBeenCalled()
  },
)

it.each([true, false])('checks reply paths with changed files available: %s', async (available) => {
  const filename = 'src/Widgets/PaymentFlow/QuickExport-V2/BuildSummary.ts'
  const fake = setup({
    answer: model([{ thread: 'T1', outcome: 'open', why: 'See `' + filename + ':12`' }]),
  })
  if (available) fake.io.listFiles.mockResolvedValue([{ filename }])
  else fake.io.listFiles.mockRejectedValue(new Error('offline'))
  const line = await run(fake)
  expect(line.outcome).toBe(available ? 'applied' : 'held')
  if (available)
    expect(fake.deps.createAnswerIo).toHaveBeenCalledWith(
      { repo: 'acme/widgets', pr: 4 },
      new Set([filename]),
    )
  expect(fake.reply).toHaveBeenCalledTimes(available ? 1 : 0)
})
