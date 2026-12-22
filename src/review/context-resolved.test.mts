import { describe, expect, it } from 'vitest'

import { snapReviewNote } from '../review-payload/remap.mts'
import type { PrConversation, ReviewThread, ThreadComment } from './context-query.mts'
import { renderFollowUpContext } from './context-render.mts'
import { withoutReposted } from './context/unchecked-blocker.mts'
import { buildFollowUpContext, type PriorFinding } from './context.mts'
import { reviewMarker } from './render.mts'
import { replyMarker } from './replies/marker.mts'

const HEAD = 'c'.repeat(40)
const REVIEWED = 'a'.repeat(40)
const BLOCKER = '**[blocking · correctness]** Trigger stays active\n\nWhy it matters.'

function comment(login: string, body: string): ThreadComment {
  return { author: { login }, body, createdAt: 't', pullRequestReview: { id: 'R1' } }
}

function build(thread: Partial<ReviewThread>, comments = [comment('bot', BLOCKER)]) {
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
      nodes: [
        {
          id: 'R1',
          author: { login: 'bot' },
          state: 'CHANGES_REQUESTED',
          body: reviewMarker(REVIEWED, 'Request Changes', 'high'),
          submittedAt: null,
          commit: { oid: REVIEWED },
        },
      ],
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

  it('leaves the older copy of a blocker posted again to its newer thread', () => {
    const prior = (rest: Partial<PriorFinding>): PriorFinding => ({
      threadId: 'T1',
      severity: 'blocking',
      pillar: 'correctness',
      title: 'Trigger stays active',
      path: 'a.rs',
      line: 3,
      outdated: false,
      ...rest,
    })
    const again = prior({ threadId: 'T2', line: 9 })
    expect(withoutReposted([prior({})], [again])).toEqual([])
    expect(withoutReposted([prior({}), again], [])).toEqual([again])
    const others = [prior({ path: 'b.rs' }), prior({ title: 'Other' }), prior({ pillar: 'rules' })]
    expect(withoutReposted(others, [again])).toEqual(others)
  })

  it('does not take the word of a marker someone else wrote', () => {
    const forged = [comment('bot', BLOCKER), comment('dev', replyMarker('settled'))]
    expect(build({}, forged).resolvedBlockers).toHaveLength(1)
  })
})
