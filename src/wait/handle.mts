import type { ReviewDeps } from '../cli/deps.mts'
import type { RepliesLine } from '../cli/command-replies-line.mts'
import type { PullTarget } from '../review/index.mts'
import { parkedRequests } from '../review/park-record.mts'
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
 * One entry per pull request at its newest head, for the request label events that survive:
 * not an issue, the pull request open or merged (a closed one is not), the request label still on it (the
 * label is the truth, events replay), and the head not already reviewed, held or in progress
 * (`preflight`, the check `run` makes first).
 */
export async function handleRequests(
  events: readonly HarnessEvent[],
  ctx: HandleContext,
  batch: Batch,
): Promise<void> {
  const newest = new Map<string, Parcel>()
  const seenOwn = new Set<string>()
  let parked: Set<string> | undefined
  for (const event of events) {
    if (event.issue !== undefined && event.issue !== null) drop(batch, 'issue')
    else {
      // Another machine can use the same identity. With no local record, vet the live
      // request below. A local requeue can still veto a head it just gave up on.
      const own = isTrustedAuthor(event.sender?.login, ctx.own)
      for (const pull of pullsOf(event)) {
        const parcel: Parcel = { pull, headSha: event.headSha ?? null }
        if (own) {
          const id = `${key(pull)}@${parcel.headSha ?? ''}`
          const record =
            !seenOwn.has(id) && takeRequeue(ctx.deps.tracker(), pull, parcel.headSha, 'hold')
          seenOwn.add(id)
          if (record === false) {
            drop(batch, 'own label change')
            continue
          }
          // A shared App can restore a parked request. Only its machine knows the post mode.
          if (record === 'hold') {
            parked ??= new Set(parkedRequests(ctx.deps.tracker()).map(key))
            if (parked.has(key(pull))) {
              drop(batch, 'parked')
              continue
            }
            parcel.post = 'hold'
          }
        }
        newest.delete(key(pull))
        newest.set(key(pull), parcel)
      }
    }
  }
  await vetRequests(newest, ctx, batch)
}

/** A request to check: its pull request, the head the event named, and the post mode it was parked with. */
export type Parcel = { pull: PullTarget; headSha: string | null; post?: 'hold' }

/**
 * Adds a request; one for a pull request the batch already has is not added twice (an event and a
 * parked record can name it in one poll), and a parked hold is kept on the one that is there.
 */
function addRequest(batch: Batch, request: WaitRequest): void {
  const same = batch.requests.find(({ repo, pr }) => key({ repo, pr }) === key(request))
  if (same === undefined) batch.requests.push(request)
  else if (request.post !== undefined) same.post = request.post
}

/** Checks each request still stands (`handleRequests`) and adds it to the batch. */
export async function vetRequests(
  newest: ReadonlyMap<string, Parcel>,
  ctx: HandleContext,
  batch: Batch,
): Promise<void> {
  for (const { pull, headSha, post } of newest.values()) {
    const kept = post === undefined ? {} : { post }
    try {
      if (!(await ctx.io.isReviewable(pull))) {
        drop(batch, 'closed')
        continue
      }
      const found = await preflight(ctx.deps, pull, false)
      if (found.noop === 'already in progress') drop(batch, 'already in progress')
      else if (found.noop !== undefined) drop(batch, 'head already handled')
      else if (!found.labels.some((name) => ctx.labels.has(name.toLowerCase()))) {
        drop(batch, 'no request label')
      } else addRequest(batch, { ...pull, headSha: found.headSha, ...kept })
    } catch (error) {
      batch.problems.push(`${pull.repo}#${pull.pr}: could not check the request: ${message(error)}`)
      addRequest(batch, { ...pull, headSha, ...kept })
    }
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
