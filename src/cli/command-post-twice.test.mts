import { describe, expect, it, vi } from 'vitest'

import type { ReviewIo } from '../review/index.mts'
import { NO_CONFIGS } from '../review/rules/config.mts'
import type { TrackerIo } from '../tracker/types.mts'
import { postCommand } from './command-post.mts'
import type { ReviewDeps } from './deps.mts'

const SHA = 'e'.repeat(40)
const PULL = { repo: 'acme/widgets', pr: 4 }
const REVIEW = {
  reviewId: 'review-id-0001',
  findings: [{ pillar: 'design', severity: 'low', title: 'T', body: 'b' }],
}

/** A pull request that keeps what is posted to it, so the read-back finds it. */
function fakeIo(): ReviewIo {
  const posted: Array<{ id: number; url: string; body: string; author: string }> = []
  return {
    headSha: async () => SHA,
    listFiles: async () => [],
    listReviews: async () => [...posted],
    trustedAuthors: async () => new Set(['bot']),
    pullAuthor: async () => 'dev',
    standingReviews: async () => [],
    postReview: async (review: { body: string }) => {
      const url = 'https://example.test/r'
      posted.push({ id: 7, url, body: review.body, author: 'bot' })
      return url
    },
  } as unknown as ReviewIo
}

const tracker: TrackerIo = {
  dir: '/state',
  read: () => undefined,
  append: () => undefined,
  write: () => undefined,
  now: () => new Date('2026-05-06T07:08:09.000Z'),
}

function deps(
  writeFile: ReviewDeps['writeFile'],
  io: ReviewIo,
  runner: () => (args: readonly string[]) => Promise<string> = () => async () => '',
) {
  return {
    authMode: () => 'gh',
    configs: () => NO_CONFIGS,
    targetConfig: async () => ({ config: undefined, problems: [] }),
    createIo: () => io,
    createLabelIo: () => ({ labels: async () => [], add: async () => {}, remove: async () => {} }),
    readFile: () => JSON.stringify(REVIEW),
    writeFile,
    runner,
    tracker: () => tracker,
  } as unknown as ReviewDeps
}

describe('postCommand twice', () => {
  it('reports a second post of the same review as a no-op and posts once', async () => {
    const io = fakeIo()
    const post = vi.spyOn(io, 'postReview')
    const values = { 'head-sha': SHA, input: '/run/f.json' }
    const first = await postCommand(values, PULL, deps(vi.fn(), io))
    expect(first.outcome.alreadyPosted).not.toBe(true)
    const again = await postCommand(values, PULL, deps(vi.fn(), io))
    expect(post).toHaveBeenCalledOnce()
    expect(again.printed).toMatchObject({
      outcome: 'noop',
      reason: 'review already posted',
      urls: ['https://example.test/r'],
    })
  })

  it('completes the check on the repeat, so a post whose check write failed is finished by posting again', async () => {
    const io = fakeIo()
    const values = { 'head-sha': SHA, input: '/run/f.json' }
    const failing = vi.fn(async () => {
      throw new Error('403')
    })
    const first = await postCommand(
      values,
      PULL,
      deps(vi.fn(), io, () => failing),
    )
    expect(first.checkProblem).toBe(
      'the review is posted, but its check run was not completed: 403',
    )
    const writes: string[][] = []
    const again = await postCommand(
      values,
      PULL,
      deps(vi.fn(), io, () => async (args) => (writes.push([...args]), '')),
    )
    expect(again.outcome.alreadyPosted).toBe(true)
    expect(again.checkProblem).toBeUndefined()
    const stillFailing = await postCommand(
      values,
      PULL,
      deps(vi.fn(), io, () => failing),
    )
    expect(stillFailing.outcome.alreadyPosted).toBe(true)
    expect(stillFailing.checkProblem).toContain('check run was not completed')
    // The printed line carries it too, so the command exits non-zero until the check is written.
    expect(stillFailing.printed).toMatchObject({ checkProblem: stillFailing.checkProblem })
    // Under the gh login the completion is a commit status on the head, written without a new review.
    expect(writes.at(-1)).toEqual(
      expect.arrayContaining([`repos/acme/widgets/statuses/${SHA}`, 'state=success']),
    )
  })

  it('does not overwrite a finished check when an older review is posted again', async () => {
    const io = fakeIo()
    const values = { 'head-sha': SHA, input: '/run/f.json' }
    await postCommand(values, PULL, deps(vi.fn(), io))
    const writes: string[][] = []
    // The head's newest status is a finished success, written by the trusted login.
    const finished = () => async (args: readonly string[]) => {
      if (args.some((arg) => arg.includes('/statuses?'))) {
        return `${JSON.stringify({ id: 4, state: 'success', login: 'bot' })}\n`
      }
      writes.push([...args])
      return ''
    }
    const again = await postCommand(values, PULL, deps(vi.fn(), io, finished))
    expect(again.outcome.alreadyPosted).toBe(true)
    expect(again.checkProblem).toBeUndefined()
    expect(writes).toEqual([])
  })
})
