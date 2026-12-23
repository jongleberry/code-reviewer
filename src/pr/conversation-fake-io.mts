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

/** Issues by `owner/repo#N`, as the linked-issue query returns them; `secret/` repositories are private. */
export type FakeIssues = Record<string, { state: string; title?: string; body?: string }>

function linkedReply(query: string, issues: FakeIssues) {
  const asked = query.matchAll(
    /(r\d+): repository\(owner: "([^"]+)", name: "([^"]+)"\) \{ isPrivate issueOrPullRequest\(number: (\d+)\)/gu,
  )
  const aliases = [...asked].map(([, alias, owner, name, number]) => {
    const issue = issues[`${owner}/${name}#${number}`]
    const node = issue === undefined ? null : { __typename: 'Issue', ...issue }
    return [alias, { isPrivate: owner === 'secret', issueOrPullRequest: node }]
  })
  return { self: { isPrivate: false }, ...Object.fromEntries(aliases) }
}

/** Answers the conversation and linked-issue queries, and who the viewer is; any other call is a test failure. */
export function conversationGh(
  pull: PrConversation,
  issues: FakeIssues = {},
  olderReviews: PrReview[] = [],
): RunTextCommand {
  return async (args) => {
    if (args.includes('query={ viewer { login } }')) {
      return JSON.stringify({ data: { viewer: { login: 'my-bot' } } })
    }
    if (args.some((arg) => arg.startsWith('before='))) {
      const reviews = { nodes: olderReviews, pageInfo: { hasPreviousPage: false } }
      return JSON.stringify({ data: { repository: { pullRequest: { reviews } } } })
    }
    if (args[1] === 'graphql' && args.includes('name=r') && args.includes('owner=o')) {
      return JSON.stringify({ data: { repository: { pullRequest: pull } } })
    }
    const query = args.find((arg) => arg.includes('issueOrPullRequest'))
    if (query !== undefined) return JSON.stringify({ data: linkedReply(query, issues) })
    // The repositories a description may name in words, such as `Core #10`: every one asked for exists.
    const names = args[3]?.matchAll(
      /(r\d+): repository\(owner: "([^"]+)", name: "([^"]+)"\) \{ nameWithOwner/gu,
    )
    const found = [...(names ?? [])].map(([, alias, owner, name]) => [
      alias,
      { nameWithOwner: `${owner}/${name}` },
    ])
    if (found.length > 0) return JSON.stringify({ data: Object.fromEntries(found) })
    throw new Error(`unexpected gh ${args.join(' ')}`)
  }
}
