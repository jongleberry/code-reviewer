import type { RunTextCommand } from '../gh-cli/index.mts'
import { CONVERSATION_QUERY, olderQuery } from './conversation-graphql.mts'
import { walkOlder, type Page, type WalkOptions } from './context-older.mts'
import { assertPullTarget, type PullTarget } from './target.mts'

/** `__typename` is the GraphQL actor type (`User`, `Bot`, ...). */
export type Author = { login: string; __typename?: string } | null

export type PrReview = {
  id: string
  url?: string
  /** Hidden by a moderator or the author; the verifier does not read it. */
  isMinimized?: boolean
  author: Author
  state: string
  body: string
  submittedAt: string | null
  commit: { oid: string } | null
}

export type ThreadComment = {
  url?: string
  isMinimized?: boolean
  author: Author
  body: string
  createdAt: string
  /** When its review was submitted; `createdAt` is when it was drafted. */
  publishedAt?: string | null
  pullRequestReview: { id: string } | null
}

export type ReviewThread = {
  id: string
  isResolved: boolean
  /** Who resolved the thread; null when it is open or the account is gone. */
  resolvedBy?: { login: string } | null
  isOutdated: boolean
  path: string
  line: number | null
  /** `totalCount` is the thread's real size; `nodes` holds at most `THREAD_COMMENTS` of them. */
  comments: { totalCount?: number; nodes: ThreadComment[] }
  /** The last few comments, so a marker past the first `THREAD_COMMENTS` is still seen. */
  tail?: { nodes: ThreadComment[] }
}

export { MAX_OLDER_REVIEW_PAGES, MAX_OLDER_THREAD_PAGES } from './context-older.mts'

/** Newest comments of the pull request itself, read in one page. */
const ISSUE_COMMENTS = 30

export type PageInfo = { hasPreviousPage: boolean; startCursor?: string | null }

export type ClosingIssue = {
  number: number
  title: string
  body: string
  /** An issue of another repository can be closed too. */
  repository?: { nameWithOwner: string }
}

/** The pull request author; `__typename` is the GraphQL actor type (`User`, `Bot`, ...). */
export type PrAuthor = { login: string; __typename: string }

export type PrConversation = {
  url?: string
  createdAt?: string
  title: string
  /** Null for a deleted account. */
  author: PrAuthor | null
  body: string
  closingIssuesReferences: { nodes: ClosingIssue[] }
  headRefOid: string
  baseRefOid: string
  /** The base branch's name, which may no longer exist. */
  isCrossRepository?: boolean
  headRefName?: string
  baseRefName: string
  additions: number
  deletions: number
  /** After the walk back, `pageInfo.hasPreviousPage` is whether older reviews remain unread. */
  reviews: { nodes: PrReview[]; pageInfo?: PageInfo; totalCount?: number }
  /**
   * The newest page whole, plus the open threads (unresolved, first comment not hidden) of older
   * pages. Reply assessment also keeps older resolved threads.
   * `pageInfo.hasPreviousPage` is whether the walk hit its page cap with pages left, and
   * `unread` how many older threads it did not look at.
   */
  reviewThreads: {
    nodes: ReviewThread[]
    pageInfo?: PageInfo
    totalCount?: number
    unread?: number
  }
  /** Older reviews or threads existed, so resolved or hidden history of them was not read. */
  olderSkipped?: boolean
  comments: {
    totalCount?: number
    nodes: {
      url?: string
      author: Author
      body: string
      createdAt: string
      isMinimized?: boolean
    }[]
  }
  commits: { nodes: { commit: { oid: string; messageHeadline: string } }[] }
}

/**
 * Reads the review conversation of a pull request: the newest reviews and threads in one GraphQL
 * call, then older pages (see `walkOlder` for what is read and where it stops).
 */
export async function fetchConversation(
  target: PullTarget,
  run: RunTextCommand,
  options: WalkOptions & { comments?: number },
): Promise<PrConversation> {
  assertPullTarget(target)
  const [owner, name] = target.repo.split('/') as [string, string]
  const vars = ['-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `pr=${target.pr}`]
  const out = await run([
    'api',
    'graphql',
    '-f',
    `query=${CONVERSATION_QUERY}`,
    ...vars,
    '-F',
    `comments=${options.comments ?? ISSUE_COMMENTS}`,
  ])
  const pull = (JSON.parse(out) as { data: { repository: { pullRequest: PrConversation | null } } })
    .data.repository.pullRequest
  if (pull === null) throw new Error(`Pull request ${target.repo}#${target.pr} not found.`)

  async function older<T>(
    connection: 'reviews' | 'reviewThreads',
    before: string,
  ): Promise<Page<T>> {
    const body = await run([
      'api',
      'graphql',
      '-f',
      `query=${olderQuery(connection)}`,
      ...vars,
      '-f',
      `before=${before}`,
    ])
    const parsed = JSON.parse(body) as {
      data: { repository: { pullRequest: Record<string, Page<T>> | null } }
    }
    const page = parsed.data.repository.pullRequest?.[connection]
    if (page === undefined) throw new Error(`Pull request ${target.repo}#${target.pr} not found.`)
    return page
  }

  await walkOlder(pull, older, options)
  return pull
}
