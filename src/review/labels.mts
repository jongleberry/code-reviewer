import { replyOwner, reserveReplies, type ReleaseOwner } from './reply-owner.mts'
import { classifyFailure, type RunTextCommand } from '../gh-cli/index.mts'
import { assertPullTarget, type PullTarget } from './target.mts'
import type { LabelNames } from './settings.mts'
import { heldFrom, holdStatus, lastLabeledBy, parseTimelineRows, type Held } from './held-head.mts'
import {
  claimLost,
  type ClaimChecks,
  keepClaim,
  requeue,
  swap,
  swapClaim,
} from './label-claim-steps.mts'

export type LabelIo = {
  replyOwner?(): Promise<ReleaseOwner | undefined>
  labels(): Promise<string[]>
  /** In replies mode, reserve the PR first and return the owner's cleanup, or skip a busy PR. */
  add(names: readonly string[], replyBlockers?: readonly string[]): Promise<void | ReleaseOwner>
  remove(name: string): Promise<void>
  /** Where the timeline puts the current hold: its head (undefined when unknown) and how often it was placed. */
  heldHead(heldLabel: string): Promise<Held>
  /** Who added `label` last, from the timeline; undefined when it was never added or its actor is gone. */
  labeledBy(label: string): Promise<string | undefined>
}

export function createGhLabelIo(target: PullTarget, run: RunTextCommand): LabelIo {
  assertPullTarget(target)
  const issue = `repos/${target.repo}/issues/${target.pr}/labels`
  return {
    replyOwner: () => replyOwner(target, run),
    async labels() {
      const out = await run(['api', '--paginate', `${issue}?per_page=100`, '-q', '.[].name'])
      return out
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
    },
    async add(names, replyBlockers) {
      const release = replyBlockers
        ? await reserveReplies(target, run, this, replyBlockers)
        : undefined
      if (replyBlockers && !release) return
      try {
        await run([
          'api',
          '--method',
          'POST',
          issue,
          ...names.flatMap((n) => ['-f', `labels[]=${n}`]),
        ])
        return release
      } catch (error) {
        await release?.().catch(() => undefined)
        throw error
      }
    },
    async remove(name) {
      try {
        await run(['api', '--method', 'DELETE', `${issue}/${encodeURIComponent(name)}`, '--silent'])
      } catch (error) {
        // A label can vanish between the read and this write (another machine, a person, GitHub
        // itself); an absent label is what the caller asked for.
        if (classifyFailure(error).reason !== 'HTTP 404') throw error
      }
    },
    async heldHead(heldLabel) {
      const out = await run([
        'api',
        '--paginate',
        `repos/${target.repo}/issues/${target.pr}/timeline?per_page=100`,
        '-q',
        '.[] | select(.event == "committed" or .event == "head_ref_force_pushed" or .event == "labeled" or .event == "unlabeled") | [.event, (if .event == "labeled" or .event == "unlabeled" then (.label.name // "") else (.sha // .commit_id // "") end)] | @tsv',
      ])
      return heldFrom(parseTimelineRows(out), heldLabel)
    },
    async labeledBy(label) {
      const out = await run([
        'api',
        '--paginate',
        `repos/${target.repo}/issues/${target.pr}/timeline?per_page=100`,
        '-q',
        '.[] | select(.event == "labeled") | [(.label.name // ""), (.actor.login // "")] | @tsv',
      ])
      return lastLabeledBy(parseTimelineRows(out), label)
    },
  }
}

export type ClaimOutcome =
  | { claimed: true; added: string[]; removed: string[] }
  | { claimed: false; reason: string; labels: string[] }

/**
 * Takes a requested review: marks it in progress and clears the request. Without `force` it only
 * claims a pull request that still carries the request label, so a replayed or stale event is
 * ignored, and it declines a head the newest review already covers (`headReviewed`) once posting
 * finished: the marker rides on the first review part, so the caller proves that with the
 * completed check at the head. A requeued retry of a partial post is therefore claimed and
 * finishes publication. A pull request
 * carrying the held label is declined while the hold is on the current head (`headSha`): a person
 * has to post, skip or abort it (or `force`). A hold on an older head is stale, so the new head is
 * claimed and the swap clears the stale hold.
 */
export async function claimReview(
  io: LabelIo,
  names: LabelNames,
  options: ClaimChecks & {
    force?: boolean
    /** The newest review covers the head and its check is completed there: posting finished. */
    headReviewed?: boolean
    /** The pull request's current head, to tell a stale hold from a current one. */
    headSha?: string | undefined
    /** The pull request's head as read now; a claim for another head declines, the head moved. */
    liveHeadSha?: string | undefined
    ownClaim?: boolean // a follow-up that holds the claim: see `keepClaim`
  } = {},
) {
  const labels = await io.labels()
  if (
    options.headSha !== undefined &&
    options.liveHeadSha !== undefined &&
    options.headSha.toLowerCase() !== options.liveHeadSha.toLowerCase()
  ) {
    // The head moved since the caller pinned it; the caller reviews the new head instead.
    return { claimed: false, reason: 'head moved', labels } satisfies ClaimOutcome
  }
  if (options.ownClaim === true) return keepClaim(io, names, labels)
  if (labels.includes(names.requested) && (await io.replyOwner?.())) {
    return { claimed: false, reason: 'already in progress', labels } satisfies ClaimOutcome
  }
  if (options.force !== true && options.headReviewed === true) {
    // The newest review covers this head: answer the request without touching the verdict.
    await swap(io, [], [names.requested])
    return { claimed: false, reason: 'head already reviewed', labels } satisfies ClaimOutcome
  }
  let staleHold: Held | undefined
  if (options.force !== true && labels.includes(names.held)) {
    // A person re-requesting does not undo a hold on this head; only `force`, `post`, `skip` or
    // `abort` does. A hold on an older head is stale and gives way to the new head.
    const hold = await holdStatus(io, names, options.headSha)
    if (!hold.stale) return { claimed: false, reason: hold.reason, labels } satisfies ClaimOutcome
    staleHold = hold.held
  }
  if (options.force !== true && !labels.includes(names.requested)) {
    const reason = labels.includes(names.processing)
      ? 'already in progress'
      : `no ${names.requested} label`
    return { claimed: false, reason, labels } satisfies ClaimOutcome
  }
  // A posting run can release both labels before its check closes. Do not recreate its claim.
  const before = await io.labels()
  if (options.force !== true && !before.includes(names.requested)) {
    return { claimed: false, reason: 'claim lost', labels: before } satisfies ClaimOutcome
  }
  // A forced claim or a stale hold is cleared. Otherwise the hold stays, so the re-read below still
  // sees a hold another machine set after our first read.
  const outcome = await swapClaim(
    io,
    names,
    [names.requested, ...(options.force === true || staleHold !== undefined ? [names.held] : [])],
    before,
  )
  if (options.force === true) return { claimed: true, ...outcome } satisfies ClaimOutcome
  const lost = await claimLost(io, names, outcome, options, staleHold)
  if (lost) {
    return {
      claimed: false,
      reason: 'claim lost',
      labels: await io.labels(),
    } satisfies ClaimOutcome
  }
  return { claimed: true, ...outcome } satisfies ClaimOutcome
}

/**
 * Closes the labels of a review that is posted, or of a pull request the plan skipped: in-progress,
 * the request and a hold come off. The request is cleared too: a held review puts it back, and
 * `post` only runs for the current head, so a request still present is the one this review
 * answers. The check run records the outcome.
 */
export async function completeReview(io: LabelIo, names: LabelNames) {
  return swap(io, [], [names.processing, names.requested, names.held])
}

/**
 * Drops an in-progress review without posting. `requeue` asks again, for a failure worth retrying
 * once; never requeue automatically in a loop. `hold` is for a finished review that waits for a
 * person: it sets the held label, which no machine claims, instead of the request label, which any
 * machine would. Without either it clears a standing hold too.
 */
export async function abortReview(
  io: LabelIo,
  names: LabelNames,
  options: { requeue?: boolean; hold?: boolean } = {},
) {
  if (options.hold === true) return swap(io, [names.held], [names.processing])
  if (options.requeue === true) return requeue(io, names)
  return swap(io, [], [names.processing, names.held])
}
