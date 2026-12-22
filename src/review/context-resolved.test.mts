import { describe, expect, it } from 'vitest'

import { snapReviewNote } from '../review-payload/remap.mts'
import type { PrConversation, ReviewThread, ThreadComment } from './context-query.mts'
import { renderFollowUpContext } from './context-render.mts'
import { buildFollowUpContext } from './context.mts'
import { reviewMarker } from './render.mts'
import { replyMarker } from './replies/marker.mts'

const HEAD = 'c'.repeat(40)
const REVIEWED = 'a'.repeat(40)
const BLOCKER = '**[blocking · correctness]** Trigger stays active\n\nWhy it matters.'

function comment(login: string, body: string, id = 'R1'): ThreadComment {
  return { author: { login }, body, createdAt: 't', pullRequestReview: { id } }
}

function build(
  thread: Partial<ReviewThread>,
  comments = [comment('bot', BLOCKER)],
  newer: ReviewThread[] = [],
) {
  const pull: PrConversation = {
    title: 'Title',
    author: { login: 'dev', __typename: 'User' },
    body: '',
    closingIssuesReferences: { nodes: [] },
    headRefOid: HEAD,
    baseRefOid: 'b'.repeat(40),
    baseRefName: 'main',
    additions: 1,
    deletions: 1,
    reviews: {
      nodes: ['R1', 'R2'].map((id) => ({
        id,
        author: { login: 'bot' },
        state: 'CHANGES_REQUESTED',
        body: reviewMarker(REVIEWED, 'Request Changes', 'high'),
        submittedAt: null,
        commit: { oid: REVIEWED },
      })),
    },
    reviewThreads: {
      nodes: [
        {
          id: 'T1',
          isResolved: true,
          resolvedBy: { login: 'dev' },
          isOutdated: false,
          path: 'a.rs',
          line: 3,
          comments: { nodes: comments },
          ...thread,
        },
        ...newer,
      ],
    },
    comments: { nodes: [] },
    commits: { nodes: [] },
  }
  return buildFollowUpContext(pull, new Set(['bot[bot]']))
}

describe('blocking findings someone else resolved', () => {
  it('carries one the author resolved, with its text and the reply, apart from the open ones', () => {
    const context = build({}, [comment('bot', BLOCKER), comment('dev', 'Fixed in abc.')])
    expect(context.unresolved).toEqual([])
    expect(context.resolvedBlockers).toEqual([
      {
        threadId: 'T1',
        severity: 'blocking',
        pillar: 'correctness',
        title: 'Trigger stays active',
        path: 'a.rs',
        line: 3,
        outdated: false,
        body: 'Why it matters.',
        replies: [{ login: 'dev', text: 'Fixed in abc.' }],
      },
    ])
    const text = renderFollowUpContext(context)
    expect(text).toContain('## Unresolved review findings (0)')
    expect(text).toContain('## Blocking findings someone else resolved (1)')
    expect(text).toContain('  - reply by dev: Fixed in abc.')
  })

  it('carries one moved to the nearest diff line, resolved or open', () => {
    const moved = [comment('bot', `${snapReviewNote('b.rs', 86)}\n\n${BLOCKER}`)]
    expect(build({}, moved).resolvedBlockers).toMatchObject([
      { title: 'Trigger stays active', body: 'Why it matters.' },
    ])
    expect(build({ isResolved: false }, moved).unresolved).toMatchObject([
      { title: 'Trigger stays active' },
    ])
  })

  it('carries one whose resolver is unknown, or that this reviewer last judged open', () => {
    expect(build({ resolvedBy: null }).resolvedBlockers).toHaveLength(1)
    const judged = [
      comment('bot', BLOCKER),
      comment('bot', replyMarker('settled')),
      comment('bot', replyMarker('open')),
    ]
    expect(build({}, judged).resolvedBlockers).toHaveLength(1)
  })

  it('leaves out one this reviewer resolved, settled or lowered, and any lower severity', () => {
    expect(build({ resolvedBy: { login: 'bot' } })).not.toHaveProperty('resolvedBlockers')
    for (const marker of [replyMarker('settled'), replyMarker('downgraded', 'medium')]) {
      const thread = [comment('bot', BLOCKER), comment('bot', marker)]
      expect(build({}, thread)).not.toHaveProperty('resolvedBlockers')
    }
    const high = [comment('bot', '**[high · correctness]** Title\n\nWhy')]
    expect(build({}, high)).not.toHaveProperty('resolvedBlockers')
  })

  it('leaves out one lowered before a later "still open", or settled past the first comments', () => {
    const lowered = [
      comment('bot', BLOCKER),
      comment('bot', replyMarker('downgraded', 'medium')),
      comment('bot', replyMarker('open')),
    ]
    expect(build({}, lowered)).not.toHaveProperty('resolvedBlockers')
    const tail = { nodes: [comment('bot', replyMarker('settled'))] }
    expect(build({ tail })).not.toHaveProperty('resolvedBlockers')
  })

  it('carries one settled before comments that were not read, unless the newest ones settle it', () => {
    const settled = comment('bot', replyMarker('settled'))
    const nodes = [comment('bot', BLOCKER), settled]
    const tail = { nodes: [comment('dev', 'Done.')] }
    const count = (totalCount: number, newest = tail) =>
      build({ comments: { totalCount, nodes }, tail: newest }).resolvedBlockers?.length ?? 0
    expect(count(3)).toBe(0)
    expect(count(4)).toBe(1)
    expect(count(4, { nodes: [settled] })).toBe(0)
  })

  it('leaves the older copy of a blocker posted again to its newest thread, whatever its state', () => {
    const again = (rest: Partial<ReviewThread>, body = BLOCKER): ReviewThread => ({
      id: 'T2',
      isResolved: true,
      resolvedBy: { login: 'dev' },
      isOutdated: false,
      path: 'a.rs',
      line: 9,
      comments: { nodes: [comment('bot', body, 'R2')] },
      ...rest,
    })
    const settled = {
      nodes: [comment('bot', BLOCKER, 'R2'), comment('bot', replyMarker('settled'), 'R2')],
    }
    const ids = (newer: ReviewThread) =>
      (build({}, undefined, [newer]).resolvedBlockers ?? []).map((finding) => finding.threadId)
    expect(ids(again({ isResolved: false }))).toEqual([])
    expect(ids(again({ comments: settled }))).toEqual([])
    expect(ids(again({ resolvedBy: { login: 'bot' } }))).toEqual([])
    expect(ids(again({}))).toEqual(['T2'])
    // A different finding hides nothing, and neither does one of the same review with the same title.
    const sameReview = { nodes: [comment('bot', BLOCKER)] }
    expect(ids(again({ comments: sameReview, resolvedBy: { login: 'bot' } }))).toEqual(['T1'])
    expect(ids(again({ path: 'b.rs' }))).toEqual(['T1', 'T2'])
    expect(ids(again({}, BLOCKER.replace('Trigger', 'Index')))).toEqual(['T1', 'T2'])
    expect(ids(again({}, BLOCKER.replace('correctness', 'rules')))).toEqual(['T1', 'T2'])
  })

  it('does not take the word of a marker someone else wrote', () => {
    const forged = [comment('bot', BLOCKER), comment('dev', replyMarker('settled'))]
    expect(build({}, forged).resolvedBlockers).toHaveLength(1)
  })
})
