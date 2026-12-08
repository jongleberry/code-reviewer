import { describe, expect, it, vi } from 'vitest'

import type { ReviewInput } from './finding.mts'
import type { ReviewIo } from './github.mts'
import { abortReview, claimReview, completeReview, type LabelIo } from './labels.mts'
import { postFinalReview } from './post.mts'
import { reviewStatus } from './status.mts'
import { DEFAULT_LABELS } from './settings.mts'

const { requested: REQUESTED_LABEL } = DEFAULT_LABELS

const SHA = 'c'.repeat(40)

function labelIo(initial: string[]): LabelIo {
  const set = new Set(initial)
  return {
    labels: async () => [...set],
    heldHead: async () => ({ head: undefined, placements: 0 }),
    labeledBy: async () => undefined,
    add: async (names) => {
      for (const name of names) set.add(name)
    },
    remove: async (name) => {
      set.delete(name)
    },
  }
}

const input: ReviewInput = {
  effort: 'high',
  summary: '',
  skipped: [],
  questions: [],
  findings: ['a', 'b'].map((title, line) => ({
    pillar: 'rules',
    severity: 'low' as const,
    title,
    body: 'B',
    path: 'a.ts',
    line: line + 1,
  })),
}

describe('retry after a partial post', () => {
  it('claims the requeued retry and finishes publication', async () => {
    const reviews: string[] = []
    let failSecond = true
    const io: ReviewIo = {
      headSha: async () => SHA,
      descriptionHash: async () => 'd'.repeat(64),
      diff: async () => '',
      listFiles: async () => [{ filename: 'a.ts', patch: '@@ -0,0 +1,2 @@\n+x\n+y\n' }],
      listReviews: async () =>
        reviews.map((body, at) => ({ id: at + 1, url: `u${at}`, body, author: 'bot' })),
      trustedAuthors: async () => new Set(['bot']),
      pullAuthor: async () => 'dev',
      standingReviews: async () => [],
      dismissReview: async () => undefined,
      isMerged: async () => false,
      postReview: vi.fn(async (review) => {
        if (reviews.length === 1 && failSecond) throw new Error('boom')
        reviews.push(review.body)
        return 'url'
      }),
    }
    const labels = labelIo([REQUESTED_LABEL])
    const limits = { maxComments: 1, maxBodyChars: 60_000 }

    await claimReview(labels, DEFAULT_LABELS, { headReviewed: false })
    await expect(postFinalReview(io, input, SHA, { limits })).rejects.toThrow('boom')
    await abortReview(labels, DEFAULT_LABELS, { requeue: true })

    // The first part carries the marker, so the head looks reviewed by its marker alone; the check
    // run was never completed, so the caller does not call it finished and the retry is claimed.
    const status = await reviewStatus(io)
    expect(status.current).toBe(true)

    const retry = await claimReview(labels, DEFAULT_LABELS, { headReviewed: false })
    expect(retry).toMatchObject({ claimed: true })

    failSecond = false
    reviews.length = 0
    await postFinalReview(io, input, SHA, { limits })
    expect(reviews).toHaveLength(2)
    await completeReview(labels, DEFAULT_LABELS)
    expect(await labels.labels()).toEqual([])

    const again = labelIo([REQUESTED_LABEL])
    await expect(claimReview(again, DEFAULT_LABELS, { headReviewed: true })).resolves.toMatchObject(
      {
        claimed: false,
      },
    )
  })
})
