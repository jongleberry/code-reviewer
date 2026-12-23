import { describe, expect, it } from 'vitest'

import { getContext, type ContextOptions } from './context.mts'
import {
  BASE,
  conversation,
  conversationGh,
  HEAD,
  OLD,
  review,
  said,
  thread,
  type FakeIssues,
} from './conversation-fake-io.mts'
import { reviewMarker } from './markers.mts'
import type { PrConversation } from '../review/context-query.mts'

const target = { repo: 'o/r', pr: 7 }
const day = (n: number) => `2026-12-0${n}T00:00:00Z`
const at = (n: number, login: string | null, body: string, reviewId?: string) => ({
  ...said(login, body, reviewId),
  createdAt: day(n),
})
const read = (pull: PrConversation, options?: ContextOptions, issues?: FakeIssues) =>
  getContext({ ...target, gh: conversationGh(pull, issues), reviewer: { marker: 'mine' } }, options)

describe('getContext', () => {
  it('returns the pull request and everything written on it, with who wrote it', async () => {
    const pull = conversation(
      [
        review('R1', { author: { login: 'my-bot' }, body: reviewMarker('mine', { sha: OLD }) }),
        review('R2', { state: 'PENDING' }),
        review('R3', { author: null, commit: null, submittedAt: null, isMinimized: true }),
      ],
      [
        thread('T1', [at(3, 'author', 'Why?', 'R1')], {
          isResolved: true,
          resolvedBy: { login: 'author' },
        }),
      ],
      {
        url: 'https://github.com/o/r/pull/7',
        commits: { nodes: [{ commit: { oid: HEAD, messageHeadline: 'Retry' } }] },
        comments: {
          totalCount: 5,
          nodes: [
            { ...at(1, 'ci', 'Report'), author: { login: 'ci', __typename: 'Bot' }, url: 'u' },
            { ...at(2, null, 'Spam'), isMinimized: true },
          ],
        },
      },
    )
    const found = await read(pull)
    expect(found).toMatchObject({
      ...target,
      url: 'https://github.com/o/r/pull/7',
      title: 'Retry a timed-out upload',
      author: 'author',
      body: 'Retries once.',
      headSha: HEAD,
      baseSha: BASE,
      baseRef: 'main',
      commits: [{ sha: HEAD, headline: 'Retry' }],
      issues: [],
      comments: [
        { author: 'ci', bot: true, own: false, hidden: false, url: 'u', body: 'Report' },
        { author: null, bot: false, hidden: true, url: null },
      ],
      reviews: [
        { id: 'R1', own: true, sha: HEAD, state: 'COMMENTED' },
        { id: 'R3', author: null, sha: null, submittedAt: null, hidden: true },
      ],
      threads: [{ id: 'T1', resolved: true, resolvedBy: 'author', commentsUnread: 0 }],
      review: { id: 'R1', sha: OLD },
      findings: [{ threadId: 'T1' }],
      since: null,
      readThrough: day(3),
      unread: { reviews: false, threads: 0, comments: 3 },
      problems: [],
    })
  })

  it('handles a deleted author and a conversation with nothing in it', async () => {
    const gh = conversationGh(conversation([], [], { author: null }))
    const found = await getContext({ ...target, gh })
    expect(found).toMatchObject({ author: null, url: null, review: null, readThrough: null })
  })
})

describe('getContext since', () => {
  const conversationSince = (marker: { readThrough?: string }) =>
    conversation(
      [
        review('R1', {
          submittedAt: day(4),
          body: reviewMarker('mine', { sha: OLD, ...marker }),
        }),
        review('R2', { author: { login: 'other' }, submittedAt: day(1) }),
        review('R3', { author: { login: 'other' }, submittedAt: day(5) }),
      ],
      [
        thread('T1', [at(1, 'my-bot', 'Leak', 'R1'), at(5, 'author', 'Fixed')]),
        thread('T2', [at(1, 'my-bot', 'Slow', 'R1'), at(5, 'my-bot', 'Settled')]),
      ],
      {
        createdAt: day(1),
        comments: { nodes: [at(3, 'author', 'Early'), at(5, 'author', 'Late')] },
      },
    )
  const ids = (found: Awaited<ReturnType<typeof read>>) => ({
    since: found.since,
    comments: found.comments.map((comment) => comment.body),
    reviews: found.reviews.map(({ id }) => id),
    threads: found.threads.map(({ id }) => id),
  })

  it('keeps what others wrote after the last review was posted, and whole threads', async () => {
    const found = await read(conversationSince({}), { since: 'last-review' })
    expect(ids(found)).toEqual({
      since: day(4),
      comments: ['Late'],
      reviews: ['R3'],
      threads: ['T1'],
    })
    expect(found.threads[0]?.comments).toHaveLength(2)
    // The findings are the reviewer's state, not news: all of them stay.
    expect(found.findings).toHaveLength(2)
  })

  it('keeps what was written while the last review ran, when the review recorded what it read', async () => {
    const pull = conversationSince({ readThrough: day(2) })
    const found = await read(pull, { since: 'last-review' })
    expect(ids(found)).toMatchObject({ since: day(2), comments: ['Early', 'Late'] })
  })

  it('counts a comment as new from when its review was submitted, not when it was drafted', async () => {
    const drafted = { ...at(3, 'other', 'Racy', 'R3'), publishedAt: day(6) }
    const pull = conversationSince({})
    pull.reviewThreads.nodes.push(thread('T3', [drafted]))
    const found = await read(pull, { since: 'last-review' })
    expect(ids(found).threads).toEqual(['T1', 'T3'])
    expect(found.readThrough).toBe(day(6))
  })

  it('says when older reviews were not read', async () => {
    const own = review('R1', { body: reviewMarker('mine', { sha: OLD }) })
    const pull = conversation([own])
    expect((await read(pull)).unread.reviews).toBe(false)
    pull.reviews.pageInfo = { hasPreviousPage: true, startCursor: 'c' }
    expect((await read(pull)).unread.reviews).toBe(true)
  })

  it('takes a time, and refuses one it cannot read', async () => {
    const pull = conversationSince({})
    expect(ids(await read(pull, { since: { time: day(2) } })).comments).toHaveLength(2)
    await expect(read(pull, { since: { time: 'yesterday' } })).rejects.toThrow('ISO 8601')
  })

  it('leaves nothing out when there is no last review', async () => {
    const pull = conversation([review('R1')])
    expect(ids(await read(pull, { since: 'last-review' }))).toMatchObject({
      since: null,
      reviews: ['R1'],
    })
  })
})

describe('getContext linked issues', () => {
  const pull = conversation([], [], {
    body: 'Fixes #4 and Lib/Core#5. See #6, secret/plans#8 and #9.',
    closingIssuesReferences: {
      nodes: [
        { number: 4, title: '', body: '' },
        { number: 5, title: '', body: '', repository: { nameWithOwner: 'lib/core' } },
      ],
    },
  })
  const issues = {
    'o/r#4': { state: 'OPEN', title: 'Uploads fail', body: 'x'.repeat(5000) },
    'lib/core#5': { state: 'CLOSED', title: 'Timeout' },
    'o/r#6': { state: 'OPEN', title: 'Epic' },
    'secret/plans#8': { state: 'OPEN', title: 'Private' },
  }

  it('reads each whole, says which it closes, and withholds a private one', async () => {
    const found = await read(pull, {}, issues)
    expect(found.issues).toMatchObject([
      { ref: 'o/r#4', closes: true, state: 'open', title: 'Uploads fail' },
      { ref: 'lib/core#5', closes: true, state: 'closed' },
      { ref: 'o/r#6', closes: false },
    ])
    expect(found.issues[0]?.body).toHaveLength(5000)
    expect(found.problems.join('\n')).toMatch(/o\/r#9[^\n]*\n.*secret\/plans#8 is in a private/u)
  })

  it('finds the repository a description names in words', async () => {
    const named = conversation([], [], { body: 'Needs Core #10.' })
    const found = await read(named, {}, { 'o/Core#10': { state: 'OPEN', title: 'Release' } })
    expect(found.issues).toMatchObject([{ ref: 'o/Core#10', closes: false, title: 'Release' }])
  })

  it('says when it stops at the most issues to read', async () => {
    const found = await read(pull, { maxIssues: 1 }, issues)
    expect(found.issues).toHaveLength(1)
    expect(found.problems).toEqual(['Only 1 of 5 linked issues were read.'])
  })
})
