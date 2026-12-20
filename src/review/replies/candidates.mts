import type { Severity } from '../finding.mts'
import type { AuthorReply } from './thread-read.mts'

/** An earlier finding with new author replies, as the judging call sees it. */
export type ReplyCandidate = {
  thread: string
  /** The severity the finding stands at now: its posted one, or the one this reviewer lowered it to. */
  severity: Severity
  pillar: string
  title: string
  path: string | null
  line: number | null
  /** The start of the finding's own comment, which says what would settle it. */
  finding: string
  replies: AuthorReply[]
  /**
   * Set only when the head moved since the review: the git diff of the finding's file from the
   * reviewed commit to the current head, which the author's reply may be about. Untrusted code.
   */
  sinceDiff?: string
  /**
   * Set with `sinceDiff`: every file changed since the reviewed commit (capped), because the fix
   * may be in a file other than the finding's own. Untrusted names.
   */
  sinceFiles?: string[]
  /**
   * Set with `sinceDiff`: the diffs of the other changed files that the finding or a reply names,
   * within a total size cap. Untrusted code.
   */
  sinceOtherDiffs?: Array<{ path: string; diff: string }>
}

/** An author question posted as a thread, with the author's new replies, as the judging call sees it. */
export type QuestionCandidate = {
  thread: string
  question: string
  /** What the answer changes about the review. */
  why: string
  replies: AuthorReply[]
  /** As for a finding: set only when the head moved since the review, with no file to diff here. */
  sinceDiff?: string
}

/** A thread the judging call reads: an earlier finding or an author question. */
export type JudgedCandidate = ReplyCandidate | QuestionCandidate

/** An earlier finding still open; it counts toward the verdict. */
export type StandingFinding = {
  /** Null for a finding in the review body, which has no thread. */
  thread: string | null
  severity: Severity
  pillar: string
  title: string
  body?: string
  path: string | null
  line: number | null
}
