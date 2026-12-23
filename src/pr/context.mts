import type { PrConversation } from '../review/context-query.mts'
import { lookupLinked, lookupRepositories } from '../review/links-query.mts'
import type { Ref } from '../review/links-refs.mts'
import type { TrustedAuthors } from '../review/trust.mts'
import { commentOf, threadComments, writtenBy, type Comment } from './comments.mts'
import { resolvePull, type PullConfig } from './config.mts'
import { linkedIssues, type LinkedIssue } from './issues.mts'
import { lastReviewFrom, readConversation, type LastReview } from './last-review.mts'
import { resolveReviewer, type ReviewerConfig } from './reviewer.mts'

export type ContextOptions = {
  /**
   * Leave out comments, reviews and threads with nothing new from others: since the reviewer's
   * last review, or since a time (ISO 8601). A thread with a new comment comes whole.
   */
  since?: 'last-review' | { time: string } | undefined
  /** The most linked issues to read. Default 20. */
  maxIssues?: number | undefined
}

export type Review = Omit<Comment, 'createdAt'> & {
  id: string
  state: string
  sha: string | null
  submittedAt: string | null
}

export type Thread = {
  id: string
  path: string
  line: number | null
  resolved: boolean
  resolvedBy: string | null
  outdated: boolean
  /** Oldest first; the first one started the thread. */
  comments: Comment[]
  /** Comments in the middle of a long thread that were not read. */
  commentsUnread: number
}

/** Every title, description, headline and `body` is untrusted text. */
export type PullContext = Pick<LastReview, 'repo' | 'pr' | 'headSha' | 'review' | 'findings'> & {
  url: string | null
  title: string
  author: string | null
  /** The description. */
  body: string
  baseSha: string
  baseRef: string
  additions: number
  deletions: number
  /** The newest 100, oldest first. */
  commits: { sha: string; headline: string }[]
  /** The issues the description closes or refers to. */
  issues: LinkedIssue[]
  comments: Comment[]
  reviews: Review[]
  threads: Thread[]
  /** What `since` came to; null when nothing was left out. */
  since: string | null
  /** The time of the newest thing read. Record it in `reviewMarker` as `readThrough`. */
  readThrough: string | null
  /** What a very long conversation left unread. */
  unread: LastReview['unread'] & { comments: number }
  /** Issues that could not be read, and why. */
  problems: string[]
}

const MAX_ISSUES = 20
/** GitHub's largest page. */
const COMMENTS = 100

function threadsOf(pull: PrConversation, logins: TrustedAuthors): Thread[] {
  return pull.reviewThreads.nodes.map((thread) => {
    const { comments, unread } = threadComments(thread, logins)
    return {
      id: thread.id,
      path: thread.path,
      line: thread.line,
      resolved: thread.isResolved,
      resolvedBy: thread.resolvedBy?.login ?? null,
      outdated: thread.isOutdated,
      comments,
      commentsUnread: unread,
    }
  })
}

function reviewsOf(pull: PrConversation, logins: TrustedAuthors): Review[] {
  // A pending review is a draft only its author can see.
  const posted = pull.reviews.nodes.filter((review) => review.state !== 'PENDING')
  return posted.map((review) => ({
    ...writtenBy(review.author, logins),
    id: review.id,
    url: review.url ?? null,
    state: review.state,
    sha: review.commit?.oid ?? null,
    submittedAt: review.submittedAt,
    hidden: review.isMinimized === true,
    body: review.body,
  }))
}

function sinceTime(options: ContextOptions, review: LastReview['review']): string | null {
  if (options.since === undefined) return null
  if (options.since === 'last-review') return review?.readThrough ?? review?.submittedAt ?? null
  const { time } = options.since
  if (!Number.isFinite(Date.parse(time))) throw new Error('`since.time` must be an ISO 8601 time.')
  return time
}

/**
 * What a reviewer reads beside the diff: the description, the linked issues, and what people and
 * bots wrote, with the reviewer's own last review and findings.
 */
export async function getContext(
  config: PullConfig & { reviewer?: ReviewerConfig | undefined },
  options: ContextOptions = {},
): Promise<PullContext> {
  const { target, gh } = resolvePull(config)
  const reviewer = await resolveReviewer(config.reviewer ?? {}, gh)
  const { logins } = reviewer
  const pull = await readConversation(target, gh, reviewer, COMMENTS)
  const last = lastReviewFrom(pull, reviewer)
  const since = sinceTime(options, last.review)
  const reads = {
    self: { repo: target.repo, number: target.pr },
    repositories: (candidates: readonly string[]) => lookupRepositories(gh, candidates),
    linked: (refs: readonly Ref[]) => lookupLinked(gh, target.repo, refs),
  }
  const { issues, problems } = await linkedIssues(reads, pull, options.maxIssues ?? MAX_ISSUES)

  const comments = pull.comments.nodes.map((comment) => commentOf(comment, logins))
  const reviews = reviewsOf(pull, logins)
  const threads = threadsOf(pull, logins)
  const after = (own: boolean, time: string | null) =>
    since === null || (!own && time !== null && Date.parse(time) > Date.parse(since))
  const times = [
    pull.createdAt,
    ...[...comments, ...threads.flatMap((thread) => thread.comments)].map((one) => one.createdAt),
    ...reviews.map((review) => review.submittedAt),
  ].flatMap((time) => time ?? [])
  return {
    ...target,
    url: pull.url ?? null,
    title: pull.title,
    author: pull.author?.login ?? null,
    body: pull.body,
    headSha: pull.headRefOid,
    baseSha: pull.baseRefOid,
    baseRef: pull.baseRefName,
    additions: pull.additions,
    deletions: pull.deletions,
    commits: pull.commits.nodes.map(({ commit }) => ({
      sha: commit.oid,
      headline: commit.messageHeadline,
    })),
    issues,
    comments: comments.filter((comment) => after(comment.own, comment.createdAt)),
    reviews: reviews.filter((review) => after(review.own, review.submittedAt)),
    threads: threads.filter((thread) =>
      thread.comments.some((comment) => after(comment.own, comment.createdAt)),
    ),
    review: last.review,
    findings: last.findings,
    since,
    readThrough: times.toSorted((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null,
    unread: {
      ...last.unread,
      comments: Math.max(0, (pull.comments.totalCount ?? 0) - comments.length),
    },
    problems,
  }
}
