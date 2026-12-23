import { describe, expect, it } from 'vitest'

import {
  BASE,
  conversation,
  conversationGh,
  HEAD,
  OLD,
  review,
  said,
  thread,
} from './conversation-fake-io.mts'
import { getLastReview, lastReviewFrom } from './last-review.mts'
import { findingMarker, reviewMarker } from './markers.mts'
import { reviewFormat } from './review-format.mts'
import type { ReviewerConfig } from './reviewer.mts'
import type { PrConversation } from '../review/context-query.mts'

const target = { repo: 'o/r', pr: 7 }
const read = (pull: PrConversation, reviewer?: ReviewerConfig) =>
  getLastReview({ ...target, gh: conversationGh(pull), reviewer })

describe('getLastReview by marker', () => {
  const marker = 'mine'
  const first = review('R1', {
    body: `${reviewMarker(marker, { sha: OLD, baseSha: BASE, verdict: 'block' })}\nFix this.`,
    state: 'CHANGES_REQUESTED',
    url: 'https://github.com/o/r/pull/7#r1',
  })

  it('returns the commit, base and verdict it recorded, over what GitHub says', async () => {
    const other = review('R2', { body: reviewMarker('other', { sha: HEAD }) })
    const forged = review('R3', {
      author: { login: 'someone' },
      body: reviewMarker(marker, { sha: HEAD }),
    })
    const found = await read(conversation([first, other, forged]), { marker })
    expect(found).toMatchObject({
      ...target,
      headSha: HEAD,
      unread: { reviews: false, threads: 0 },
    })
    expect(found.review).toMatchObject({
      id: 'R1',
      sha: OLD,
      baseSha: BASE,
      verdict: 'block',
      state: 'CHANGES_REQUESTED',
      author: 'my-bot',
      url: 'https://github.com/o/r/pull/7#r1',
    })
  })

  it('returns what became of each finding, of earlier reviews too', async () => {
    const latest = review('R2', {
      body: [
        reviewMarker(marker, { sha: HEAD }),
        findingMarker(marker, { title: 'No test', path: 'src/b.mts' }),
        'Add one.',
      ].join('\n'),
    })
    const inline = `${findingMarker(marker, { title: 'Leak', severity: 'high' })}\nClose it.`
    const snapped =
      '_Regarding `src/a.mts:9` (not in the diff hunk; posted on the nearest commentable line)._\n\n'
    const pull = conversation(
      [first, latest],
      [
        thread(
          'T1',
          [said('my-bot', snapped + inline, 'R1'), said('author', 'Done'), said('my-bot', 'Yes')],
          { isResolved: true, resolvedBy: { login: 'author' } },
        ),
        thread('T2', [said('my-bot', 'Unmarked', 'R1'), said(null, 'Why?')]),
        thread('T3', [said('other', inline, 'R9')]),
        thread('T4', [said('my-bot', inline)]),
        thread('T5', []),
      ],
    )
    const { findings } = await read(pull, { marker, logins: ['my-bot[bot]'] })
    expect(findings).toMatchObject([
      {
        threadId: 'T1',
        reviewId: 'R1',
        title: 'Leak',
        severity: 'high',
        body: 'Close it.',
        path: 'src/a.mts',
        line: 4,
        resolved: true,
        resolvedBy: 'author',
        replies: [
          { author: 'author', own: false, body: 'Done' },
          { author: 'my-bot', own: true, body: 'Yes' },
        ],
      },
      { threadId: 'T2', title: null, body: 'Unmarked', replies: [{ author: null, own: false }] },
      { threadId: null, reviewId: 'R2', title: 'No test', path: 'src/b.mts', body: 'Add one.' },
    ])
  })

  it('looks past a review of another system by the same login for its own on an older page', async () => {
    const other = `<!-- final-review sha=${HEAD} verdict=Approve effort=high -->`
    const pull = conversation([review('R2', { body: other })])
    pull.reviews.pageInfo = { hasPreviousPage: true, startCursor: 'c' }
    const gh = conversationGh(pull, {}, [first])
    const found = await getLastReview({ ...target, gh, reviewer: { marker } })
    expect(found.review).toMatchObject({ id: 'R1', sha: OLD })
  })

  it('leaves out a review that was not submitted, and its comments', async () => {
    const draft = review('R2', { state: 'PENDING', body: reviewMarker(marker, { sha: HEAD }) })
    const pull = conversation(
      [first, draft],
      [
        thread('T1', [
          said('my-bot', 'Leak', 'R1'),
          said('author', 'No'),
          said('my-bot', 'x', 'R2'),
        ]),
        thread('T2', [said('my-bot', 'Draft', 'R2')]),
      ],
    )
    const found = await read(pull, { marker })
    expect(found.review).toMatchObject({ id: 'R1' })
    expect(found.findings).toMatchObject([
      { threadId: 'T1', replies: [{ body: 'No' }], repliesUnread: 0 },
    ])
    expect(found.findings[0]?.replies).toHaveLength(1)
  })

  it('counts a draft reply once in a long thread, and returns no comment twice', async () => {
    const draft = review('R2', { state: 'PENDING' })
    const early = [said('my-bot', 'Leak', 'R1'), said('author', 'two')]
    const long = (last: string[], drafts: number, totalCount: number) => {
      const tail = [
        ...last.map((body) => said('author', body)),
        ...Array.from({ length: drafts }, () => said('my-bot', 'draft', 'R2')),
      ]
      return thread('T', [], { comments: { totalCount, nodes: early }, tail: { nodes: tail } })
    }
    const found = await read(
      conversation([first, draft], [long(['two'], 1, 3), long(['nine'], 2, 11)]),
      { marker },
    )
    const [overlapping, cut] = found.findings
    expect(overlapping?.replies.map(({ body }) => body)).toEqual(['two'])
    expect(overlapping?.repliesUnread).toBe(0)
    expect(cut?.replies.map(({ body }) => body)).toEqual(['two', 'nine'])
    // Of 11, the first two and the last one were read, and two are drafts.
    expect(cut?.repliesUnread).toBe(6)
  })

  it('has no review when only others reviewed', async () => {
    const found = await read(conversation([review('R1')]), { marker })
    expect(found).toMatchObject({ review: null, findings: [] })
  })
})

describe('getLastReview without a marker', () => {
  it('reads every review of the login, and skips the replies GitHub stores as reviews', async () => {
    const pull = conversation([
      review('R1', { commit: { oid: OLD }, state: 'APPROVED', body: '' }),
      review('R2', { body: ' ' }),
      review('R3', { state: 'PENDING' }),
      review('R4', { commit: null }),
    ])
    expect((await read(pull)).review).toMatchObject({ id: 'R1', sha: OLD, verdict: null })
  })

  it('counts a review that only posted inline findings', async () => {
    const pull = conversation(
      [review('R1', { commit: { oid: OLD } }), review('R2', { body: '' })],
      [thread('T1', [said('my-bot', 'Leak', 'R2')])],
    )
    const found = await read(pull)
    expect(found.review).toMatchObject({ id: 'R2', sha: HEAD })
    expect(found.findings).toMatchObject([{ title: null, body: 'Leak' }])
  })

  it('refuses to guess the login when the token has no viewer', async () => {
    const gh = async () => {
      throw new Error('Resource not accessible by integration')
    }
    await expect(getLastReview({ ...target, gh })).rejects.toThrow('name it in `reviewer.logins`')
  })
})

describe('getLastReview of code-reviewer', () => {
  const main = (sha: string, verdict: string, text = '') =>
    `<!-- final-review sha=${sha} verdict=${verdict} effort=high -->\n${text}`
  const inBody =
    '<details><summary>[high · tests] No test (src/b.mts:3)</summary>\n\nAdd one.\n\n</details>'

  it('joins a split review and reads its findings, past a skip notice', async () => {
    const pull = conversation(
      [
        review('R1', { body: main(OLD, 'Comment', inBody) }),
        review('R2', { body: `<!-- final-review-part sha=${OLD} part=2 -->\n${inBody}` }),
        review('R3', { body: main(HEAD, 'Skipped') }),
        review('R4', { body: 'By hand' }),
      ],
      [
        thread('T1', [said('my-bot', '**[blocking · correctness]** Leak\n\nClose it.', 'R2')]),
        thread('T2', [said('my-bot', 'A note', 'R1')]),
        thread('T3', [said('my-bot', 'By hand', 'R4')]),
      ],
    )
    const { review: last, findings } = await read(pull, { marker: 'final-review' })
    expect(last).toMatchObject({ id: 'R1', sha: OLD, verdict: 'Comment' })
    expect(last?.body).toContain('part=2')
    const correctness = { pillar: 'correctness' }
    expect(findings).toMatchObject([
      { threadId: 'T1', title: 'Leak', severity: 'blocking', data: correctness, body: 'Close it.' },
      { threadId: 'T2', title: null, body: 'A note' },
      { reviewId: 'R1', title: 'No test', path: 'src/b.mts', line: 3, body: 'Add one.' },
      { reviewId: 'R2', title: 'No test', data: { pillar: 'tests' } },
    ])
  })

  it('gives a body finding with no text an empty one', async () => {
    const bare = '<details><summary>[low · tests] No test</summary></details>'
    const pull = conversation([review('R1', { body: main(HEAD, 'Approve', bare) })])
    expect((await read(pull, { marker: 'final-review' })).findings).toMatchObject([{ body: '' }])
  })
})

describe('lastReviewFrom', () => {
  const reviewer = { logins: new Set(['my-bot']), format: reviewFormat(undefined) }

  it('says when the review may lie beyond the pages read', () => {
    const pull = conversation([])
    pull.reviews.pageInfo = { hasPreviousPage: true }
    pull.reviewThreads.unread = 3
    expect(lastReviewFrom(pull, reviewer).unread).toEqual({ reviews: true, threads: 3 })
  })

  it('reads the end of a long thread once, and counts the replies between', () => {
    const start = [said('my-bot', 'Leak', 'R1'), said('author', 'one')]
    const tail = { nodes: [said('author', 'three'), said('author', 'four')] }
    const long = (totalCount: number) => ({ comments: { totalCount, nodes: start }, tail })
    const pull = conversation(
      [review('R1')],
      [
        thread('T1', [], long(5)),
        thread('T2', [], long(3)),
        thread('T3', [], { comments: { totalCount: 4, nodes: start } }),
      ],
    )
    const bodies = lastReviewFrom(pull, reviewer).findings.map((finding) => ({
      replies: finding.replies.map((reply) => reply.body),
      unread: finding.repliesUnread,
    }))
    expect(bodies).toEqual([
      { replies: ['one', 'three', 'four'], unread: 1 },
      { replies: ['one', 'four'], unread: 0 },
      { replies: ['one'], unread: 2 },
    ])
  })
})
