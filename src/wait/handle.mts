import { dueParked, parkRequest } from '../review/park-record.mts'
import type { ReviewDeps } from '../cli/deps.mts'
import type { RepliesLine } from '../cli/command-replies-line.mts'
import type { PullTarget } from '../review/index.mts'
import { takeRequeue } from '../review/requeue-record.mts'
import { isTrustedAuthor, type TrustedAuthors } from '../review/trust.mts'
import { preflight } from '../run/preflight.mts'
import type { HarnessEvent } from './harness.mts'

/** The GitHub reads and the reply run `wait` needs beyond `ReviewDeps`, injected for tests. */
export type WaitIo = {
  isOpen(pull: PullTarget): Promise<boolean>
  /** Open, or merged: a merged pull request that carries the request label is still reviewed. */
  isReviewable(pull: PullTarget): Promise<boolean>
  /** The login of the author of a review comment; undefined when it is gone (deleted, so GitHub answers 404). */
  commentAuthor(repo: string, commentId: number): Promise<string | undefined>
  /** The same run as `code-reviewer replies --post auto`. */
  replies(pull: PullTarget): Promise<RepliesLine>
}

export type WaitRequest = {
  repo: string
  pr: number
  headSha: string | null
  /** Set for a request parked under `--post hold`: the loop dispatches it with that mode. */
  post?: 'hold'
}

/** A reply run that needs a person or failed. */
export type WaitAttention = PullTarget &
  Pick<RepliesLine, 'outcome' | 'exitCode' | 'reason' | 'attention' | 'reviewUrl' | 'applyCommand'>

export type Batch = {
  requests: WaitRequest[]
  attention: WaitAttention[]
  handled: { applied: number; noop: number }
  /** Events dropped, by why. */
  dropped: Record<string, number>
  /** Reads that failed; a request whose check failed is still returned, as `run` re-checks it. */
  problems: string[]
}

/** Comment events for one pull request that wait for its in-progress label to clear. */
export type PendingReplies = {
  pull: PullTarget
  roots: Set<number>
  events: number
  /** Polls it has waited so far. */
  tries: number
  /** The earlier review was checked; the root comment, the open state and the labels are read again. */
  vetted?: boolean
}

export type HandleContext = {
  deps: ReviewDeps
  io: WaitIo
  /** The request labels the wait was started on, lower-cased. */
  labels: ReadonlySet<string>
  /** This reviewer's own logins. */
  own: TrustedAuthors
  /** Senders to drop on top of this reviewer. */
  ignoreSenders: readonly string[]
  /** Replies on a pull request whose replies run was busy, tried again on the next poll. */
  pending: Map<string, PendingReplies>
  /** Leave the parked record of a request handed over in place; the caller drops it once a run finishes it. */
  keepParked?: boolean
}

export const emptyBatch = (): Batch => ({
  requests: [],
  attention: [],
  handled: { applied: 0, noop: 0 },
  dropped: {},
  problems: [],
})

export const key = (pull: PullTarget) => `${pull.repo.toLowerCase()}#${pull.pr}`

export const pullsOf = (event: HarnessEvent): PullTarget[] =>
  event.repo == null ? [] : (event.prs ?? []).map((pr) => ({ repo: event.repo as string, pr }))

export const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function drop(batch: Batch, why: string, count = 1): void {
  batch.dropped[why] = (batch.dropped[why] ?? 0) + count
}

export const isRequestEvent = (event: HarnessEvent, labels: ReadonlySet<string>): boolean =>
  event.label != null && labels.has(event.label.toLowerCase())

/**
 * One entry per pull request at its newest head, for the request label events that survive: not
 * this reviewer's own, not an issue, the pull request open or merged (a closed one is not), the request label still on it (the
 * label is the truth, events replay), and the head not already reviewed, held or in progress
 * (`preflight`, the check `run` makes first).
 */
export async function handleRequests(
  events: readonly HarnessEvent[],
  ctx: HandleContext,
  batch: Batch,
  owners: readonly string[],
): Promise<void> {
  const newest = new Map<string, Parcel>()
  for (const event of events) {
    if (event.issue !== undefined && event.issue !== null) drop(batch, 'issue')
    else {
      // This reviewer's own request label is dropped unless it recorded the requeue (a head that
      // kept moving, `abort --requeue`); the record lets one event through, once.
      const own = isTrustedAuthor(event.sender?.login, ctx.own)
      const pulls = pullsOf(event).filter(
        (pull) => !own || takeRequeue(ctx.deps.tracker(), pull, event.headSha),
      )
      if (own && pulls.length === 0) drop(batch, 'own label change')
      for (const pull of pulls) {
        newest.delete(key(pull))
        newest.set(key(pull), { pull, headSha: event.headSha ?? null })
      }
    }
  }
  // Vet each pull once. A duplicate event must keep the parked posting mode.
  for (const { post, finish, ...pull } of dueParked(ctx.deps.tracker(), owners)) {
    const headSha = newest.get(key(pull))?.headSha ?? null
    newest.set(key(pull), { pull, headSha, finish, ...(post === undefined ? {} : { post }) })
  }
  await vetRequests(newest, ctx, batch)
}

/** A request to check: its pull request, the head the event named, and the post mode it was parked with. */
type Parcel = {
  pull: PullTarget
  headSha: string | null
  post?: 'hold'
  finish?: () => void
}

/** Checks each request still stands (`handleRequests`) and adds it to the batch. */
async function vetRequests(
  newest: ReadonlyMap<string, Parcel>,
  ctx: HandleContext,
  batch: Batch,
): Promise<void> {
  for (const { pull, headSha, post, finish } of newest.values()) {
    const kept = post === undefined ? {} : { post }
    // A request handed to the caller keeps its parked record when the caller asked for that.
    let handedOver = false
    try {
      if (!(await ctx.io.isReviewable(pull))) {
        finish?.()
        drop(batch, 'closed')
        continue
      }
      const found = await preflight(ctx.deps, pull, false)
      if (found.noop !== undefined && found.problem) {
        const problem = `${key(pull)}: ${found.problem}`
        if (!batch.problems.includes(problem)) batch.problems.push(problem)
      }
      if (found.noop === 'already in progress') {
        const store = ctx.deps.tracker()
        if (!finish) parkRequest(store, pull, store.now().toISOString(), post)
        drop(batch, 'already in progress')
        continue
      } else if (found.noop !== undefined) drop(batch, 'head already handled')
      else if (!found.labels.some((name) => ctx.labels.has(name.toLowerCase()))) {
        if (finish)
          batch.problems.push(
            `${key(pull)}: queued request lost its request label; check whether it was withdrawn`,
          )
        drop(batch, 'no request label')
      } else {
        batch.requests.push({ ...pull, headSha: found.headSha, ...kept })
        handedOver = true
      }
    } catch (error) {
      batch.problems.push(`${pull.repo}#${pull.pr}: could not check the request: ${message(error)}`)
      batch.requests.push({ ...pull, headSha, ...kept })
      handedOver = true
    }
    // Even a failed read hands the request to run, which repeats the checks.
    if (!(ctx.keepParked === true && handedOver)) finish?.()
  }
}

export function attentionOf(
  pull: PullTarget,
  line: Omit<WaitAttention, 'repo' | 'pr'>,
): WaitAttention {
  return {
    ...pull,
    outcome: line.outcome,
    exitCode: line.exitCode,
    reason: line.reason,
    attention: line.attention,
    reviewUrl: line.reviewUrl,
    applyCommand: line.applyCommand,
  }
}
