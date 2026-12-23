import type { RunTextCommand } from '../gh-cli/exec.mts'
import type {
  PrConversation,
  PrReview,
  ReviewThread,
  ThreadComment,
} from '../review/context-query.mts'

export const HEAD = 'a'.repeat(40)
export const OLD = 'c'.repeat(40)
export const BASE = 'b'.repeat(40)

export function review(id: string, over: Partial<PrReview> = {}): PrReview {
  return {
    id,
    author: { login: 'my-bot' },
    state: 'COMMENTED',
    body: 'Looks fine.',
    submittedAt: '2026-12-01T00:00:00Z',
    commit: { oid: HEAD },
    ...over,
  }
}

export function said(login: string | null, body: string, reviewId?: string): ThreadComment {
  return {
    author: login === null ? null : { login },
    body,
    createdAt: '2026-12-01T00:00:00Z',
    pullRequestReview: reviewId === undefined ? null : { id: reviewId },
  }
}

export function thread(
  id: string,
  comments: ThreadComment[],
  over: Partial<ReviewThread> = {},
): ReviewThread {
  return {
    id,
    isResolved: false,
    isOutdated: false,
    path: 'src/a.mts',
    line: 4,
    comments: { nodes: comments },
    ...over,
  }
}

export function conversation(
  reviews: PrReview[],
  threads: ReviewThread[] = [],
  over: Partial<PrConversation> = {},
): PrConversation {
  return {
    title: 'Retry a timed-out upload',
    author: { login: 'author', __typename: 'User' },
    body: 'Retries once.',
    closingIssuesReferences: { nodes: [] },
    headRefOid: HEAD,
    baseRefOid: BASE,
    baseRefName: 'main',
    additions: 1,
    deletions: 0,
    reviews: { nodes: reviews },
    reviewThreads: { nodes: threads },
    comments: { nodes: [] },
    commits: { nodes: [] },
    ...over,
  }
}

/** Answers the conversation query, and who the viewer is; any other call is a test failure. */
export function conversationGh(pull: PrConversation, viewer = 'my-bot'): RunTextCommand {
  return async (args) => {
    if (args.includes('query={ viewer { login } }')) {
      return JSON.stringify({ data: { viewer: { login: viewer } } })
    }
    if (args[1] === 'graphql' && args.includes('name=r') && args.includes('owner=o')) {
      return JSON.stringify({ data: { repository: { pullRequest: pull } } })
    }
    throw new Error(`unexpected gh ${args.join(' ')}`)
  }
}
