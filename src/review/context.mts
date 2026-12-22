import type { PrConversation, PrReview, ReviewThread } from './context-query.mts'
import { parseBodyFindings } from './body-findings.mts'
import { parseInlineHead } from './finding-head.mts'
import { repliesOf, type ThreadReply } from './context/thread-replies.mts'
import { answeredQuestions, type AnsweredQuestion } from './context/answered-questions.mts'
import { answerableThreads, type Answerable } from './context/answerable.mts'
import { restatableThreads, type Restatable } from './context/restatable.mts'
import { othersFrom, type OtherNote } from './context/others.mts'
import {
  isUncheckedBlocker,
  postedText,
  withoutReposted,
  type PostedFinding,
} from './context/unchecked-blocker.mts'
import { latestInstance } from './last-review.mts'
import { descriptionChangedSince, descriptionHash, MARKER_RE, PART_MARKER_RE } from './markers.mts'
import { parseQuestions, type Question } from './question.mts'
import { isTrustedAuthor } from './trust.mts'

export type PriorFinding = {
  /** Null for a finding posted in the review body, which has no thread to resolve. */
  threadId: string | null
  severity: string
  pillar: string
  title: string
  path: string | null
  line: number | null
  outdated: boolean
  /** The posted text of a finding with no thread, or of one in `resolvedBlockers`; absent for an open thread. */
  body?: string
  /** Later comments of the finding's thread by anyone but this reviewer, oldest first; absent when none. */
  replies?: ThreadReply[]
  /** How many further replies were not carried; absent when all were. */
  moreReplies?: number
}

export type FollowUpContext = {
  title: string
  /** Login of the pull request author; null when the account is gone. */
  author: string | null
  /** The pull request description and closing issues: untrusted, truncated. */
  intent: { body: string; issues: { number: number; title: string; body: string }[] }
  headSha: string
  baseSha: string
  lines: number
  reviewedSha: string | null
  /** Hash of the title and description this review reads; the posted review records it. Absent in older files. */
  descriptionHash?: string
  /** The last review recorded a description hash that is no longer this one: the description changed since. Absent when it did not or the review recorded none. */
  descriptionChanged?: true
  verdict: string | null
  effort: string | null
  /** Headlines of commits after the reviewed SHA; null when it is not in the recent history. */
  commitsSince: string[] | null
  /**
   * What the conversation read left out. `threads` counts older review threads the walk back did not
   * reach (open ones may be missed); `ownReview` is set when older reviews were not read and none of
   * this reviewer's real reviews was among those read, so an earlier review may exist unseen.
   */
  unread: { threads: number; ownReview: boolean }
  /** Older resolved or hidden history was not read; nothing open was missed because of it. */
  olderSkipped: boolean
  unresolved: PriorFinding[]
  /** This reviewer's blocking findings whose thread someone else resolved, for the next review to check at the head. Absent when none. */
  resolvedBlockers?: PriorFinding[]
  /** Questions the last review asked, so a follow-up does not ask an answered one again. */
  /** Every question the last review's body lists, answered ones included; see `answeredQuestions`. */
  priorQuestions: Question[]
  /** Questions the author answered in their thread, judged by `replies`; a follow-up does not ask them again. */
  answeredQuestions?: AnsweredQuestion[]
  others: OtherNote[]
  /** Older notes of other reviewers cut by the cap, so the verifier knows the list is partial. */
  othersDropped: number
  /** Open blocking or high threads of other reviewers, which the verifier may restate. */
  restatable: Restatable[]
  /** Open threads of other reviewers this one has not spoken in; the verifier may answer them. */
  answerable: Answerable[]
}

export const BODY_CHARS = 24_000
const ISSUE_BODY_CHARS = 1500

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

export function issueExcerpt(body: string): string {
  return clip(body, ISSUE_BODY_CHARS)
}

export function isMarkedReview(review: PrReview): boolean {
  return MARKER_RE.test(review.body) || PART_MARKER_RE.test(review.body)
}

export function priorFinding(
  thread: ReviewThread,
  body: string,
  trusted: ReadonlySet<string>,
): PriorFinding | undefined {
  const head = parseInlineHead(body)
  if (head === undefined) return undefined
  const { replies, more } = repliesOf(thread, trusted)
  return {
    threadId: thread.id,
    ...head,
    path: thread.path,
    line: thread.line,
    outdated: thread.isOutdated,
    ...(replies.length > 0 ? { replies } : {}),
    ...(more > 0 ? { moreReplies: more } : {}),
  }
}

/** Distills a pull request's review conversation into what a follow-up review needs. */
export function buildFollowUpContext(
  pull: PrConversation,
  trusted: ReadonlySet<string>,
): FollowUpContext {
  // Only the posting identity's markers count: anyone else could forge one.
  const own = pull.reviews.nodes.filter((review) => isTrustedAuthor(review.author?.login, trusted))
  // A skip notice reviewed nothing, so it is not a prior review: the next review is a first one.
  const latestReview = own
    .map((review) => ({ match: MARKER_RE.exec(review.body), body: review.body }))
    .filter(({ match }) => match !== null && match[2] !== 'Skipped')
    .at(-1)
  const latest = latestReview?.match
  const reviewedSha = latest?.[1] ?? null
  const description = descriptionHash(pull.title, pull.body)
  const oids = pull.commits.nodes.map((node) => node.commit.oid)
  const index = reviewedSha === null ? -1 : oids.indexOf(reviewedSha)
  const markedIds = new Set(own.filter(isMarkedReview).map((review) => review.id))
  const unresolved: PriorFinding[] = []
  const resolvedBlockers: PostedFinding[] = []
  const posted: PostedFinding[] = []
  for (const thread of pull.reviewThreads.nodes) {
    const first = thread.comments.nodes[0]
    const reviewId = first?.pullRequestReview?.id ?? ''
    if (first === undefined || !markedIds.has(reviewId)) continue
    const finding = priorFinding(thread, first.body, trusted)
    if (finding === undefined) continue
    posted.push({ finding, reviewId })
    if (!thread.isResolved) unresolved.push(finding)
    else if (isUncheckedBlocker(thread, finding.severity, trusted))
      resolvedBlockers.push({ finding: { ...finding, body: postedText(first.body) }, reviewId })
  }
  const unchecked = withoutReposted(resolvedBlockers, posted)
  const others = othersFrom(pull, markedIds, trusted)
  const lastReviews = latestInstance(own, latest?.[1])
  const answered = answeredQuestions(pull, trusted)
  const bodyFindings = lastReviews.flatMap((review) => parseBodyFindings(review.body))
  return {
    title: pull.title,
    author: pull.author?.login ?? null,
    intent: {
      body: clip(pull.body, BODY_CHARS),
      issues: pull.closingIssuesReferences.nodes.map((issue) => ({
        number: issue.number,
        title: issue.title,
        body: issueExcerpt(issue.body),
      })),
    },
    headSha: pull.headRefOid,
    baseSha: pull.baseRefOid,
    lines: pull.additions + pull.deletions,
    reviewedSha,
    descriptionHash: description,
    ...(descriptionChangedSince(latestReview?.body, description)
      ? { descriptionChanged: true }
      : {}),
    verdict: latest?.[2] ?? null,
    effort: latest?.[3] ?? null,
    commitsSince:
      index === -1
        ? null
        : pull.commits.nodes.slice(index + 1).map((node) => node.commit.messageHeadline),
    unread: {
      threads: pull.reviewThreads.unread ?? (pull.reviewThreads.pageInfo?.hasPreviousPage ? 1 : 0),
      ownReview: latest === undefined && pull.reviews.pageInfo?.hasPreviousPage === true,
    },
    olderSkipped:
      pull.olderSkipped ??
      (pull.reviews.pageInfo?.hasPreviousPage === true ||
        pull.reviewThreads.pageInfo?.hasPreviousPage === true),
    unresolved: [...unresolved, ...bodyFindings],
    ...(unchecked.length === 0 ? {} : { resolvedBlockers: unchecked }),
    priorQuestions: lastReviews.flatMap((review) => parseQuestions(review.body)),
    answeredQuestions: answered,
    others: others.notes,
    othersDropped: others.dropped,
    restatable: restatableThreads(pull, trusted),
    answerable: answerableThreads(pull, trusted),
  }
}
