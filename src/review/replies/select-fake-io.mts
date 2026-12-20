import type { PrConversation, PrReview, ReviewThread, ThreadComment } from '../context-query.mts'
import { reviewMarker } from '../render.mts'
import { planReplies, type ReplyPlan } from './select.mts'

export const HEAD = 'a'.repeat(40)
export const OLD = 'b'.repeat(40)
export const BOT = 'reviewer[bot]'
export const TRUSTED = new Set([BOT])
export const FINDING = '**[high · correctness]** Title here\n\nbody of the finding'

export function comment(login: string | null, body: string, extra: Partial<ThreadComment> = {}) {
  return {
    author: login === null ? null : { login },
    body,
    createdAt: 't',
    pullRequestReview: null,
    url: `https://example.test/c/${body.length}`,
    ...extra,
  } satisfies ThreadComment
}

export function thread(id: string, replies: ThreadComment[], extra: Partial<ReviewThread> = {}) {
  const first = comment(BOT, FINDING, { pullRequestReview: { id: 'R1' } })
  return {
    id,
    isResolved: false,
    isOutdated: false,
    path: 'a.ts',
    line: 3,
    comments: { nodes: [first, ...replies] },
    ...extra,
  } satisfies ReviewThread
}

export function review(body: string, id = 'R1'): PrReview {
  return {
    id,
    author: { login: BOT },
    state: 'COMMENTED',
    body,
    submittedAt: null,
    commit: { oid: HEAD },
  }
}

export function pull(overrides: Partial<PrConversation> = {}): PrConversation {
  return {
    title: 'Title',
    author: { login: 'dev', __typename: 'User' },
    body: '',
    closingIssuesReferences: { nodes: [] },
    headRefOid: HEAD,
    baseRefOid: HEAD,
    baseRefName: 'main',
    additions: 1,
    deletions: 1,
    reviews: { nodes: [review(reviewMarker(HEAD, 'Request Changes', 'high'))] },
    reviewThreads: { nodes: [thread('T1', [comment('dev', 'Acknowledged, intended.')])] },
    comments: { nodes: [] },
    commits: { nodes: [{ commit: { oid: HEAD, messageHeadline: 'c' } }] },
    ...overrides,
  }
}

export const planned = (conversation: PrConversation): ReplyPlan => {
  const plan = planReplies(conversation, TRUSTED)
  if ('noop' in plan) throw new Error(plan.noop)
  return plan
}
