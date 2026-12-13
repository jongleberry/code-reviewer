import type { ClaimOutcome, LabelIo } from './labels.mts'
import type { LabelNames } from './settings.mts'
import type { Held } from './held-head.mts'

/** Adds `add` first, then removes whichever of `remove` are present, so a PR is never unlabeled. */
export async function swap(
  io: LabelIo,
  add: readonly string[],
  remove: readonly string[],
  /** Told what the swap added and what its own read saw, before any removal runs, so a caller can roll back only that. */
  onAdded?: (added: string[], before: readonly string[]) => void,
) {
  const before = await io.labels()
  const missing = add.filter((name) => !before.includes(name))
  if (missing.length > 0) await io.add(missing)
  onAdded?.(missing, before)
  const removed = remove.filter((name) => before.includes(name))
  for (const name of removed) await io.remove(name)
  return { added: missing, removed }
}

/**
 * After a stale hold was removed: whether the timeline shows the hold placed again since the
 * lookup that judged it stale. If so, the swap deleted a current hold, so put it back and drop our
 * in-progress label. Labels have no compare-and-set, so this narrows the window without closing it.
 */
async function holdReplaced(io: LabelIo, names: LabelNames, seen: Held): Promise<boolean> {
  const now = await io.heldHead(names.held).catch(() => undefined)
  if (now === undefined || now.placements <= seen.placements) return false
  await swap(io, [names.held], [names.processing])
  return true
}

// Roll back a partial swap without masking the original removal failure.
export async function swapClaim(io: LabelIo, names: LabelNames, remove: readonly string[]) {
  let seen: { added: string[]; before: readonly string[] } | undefined
  try {
    return await swap(io, [names.processing], remove, (added, before) => {
      seen = { added, before }
    })
  } catch (error) {
    // A failure before the swap changed anything has nothing to roll back. Otherwise put back only
    // the request the swap's own read saw (a forced claim without one stays without), and take off
    // only the in-progress label this swap added.
    if (seen !== undefined) {
      const { added, before } = seen
      if (before.includes(names.requested)) await io.add([names.requested]).catch(() => undefined)
      if (added.includes(names.processing)) await io.remove(names.processing).catch(() => undefined)
    }
    throw error
  }
}

// Restore only the labels this swap changed.
export async function undoClaim(
  io: LabelIo,
  names: LabelNames,
  outcome: { added: string[]; removed: string[] },
) {
  if (outcome.removed.length > 0) await io.add(outcome.removed)
  if (outcome.added.includes(names.processing)) await io.remove(names.processing)
}

export type ClaimChecks = {
  reviewedSince?: (() => Promise<boolean>) | undefined
  /** Records a same-head retry and returns a function to withdraw it. */
  recordRetry?: () => () => void
}

// Labels lack compare-and-set. A re-read catches competing writes only once visible.
export async function claimLost(
  io: LabelIo,
  names: LabelNames,
  outcome: { added: string[]; removed: string[] },
  options: ClaimChecks,
  staleHold?: Held,
): Promise<boolean> {
  const matches = (labels: string[]) =>
    labels.includes(names.processing) &&
    !labels.includes(names.requested) &&
    !labels.includes(names.held)
  // The first read can still show the state before either write. Confirm a mismatch
  // before backing off, and still check for a review if the swap is now visible.
  let after: string[]
  try {
    if (staleHold !== undefined && (await holdReplaced(io, names, staleHold))) return true
    after = await io.labels()
    if (!matches(after)) after = await io.labels()
    if (matches(after) && !(await options.reviewedSince?.())) return false
    if (!outcome.added.includes(names.processing)) return true
    await io.remove(names.processing)
  } catch (error) {
    // Roll back a failed check, never a failed restore: that would retry the add
    // after its record was withdrawn.
    await undoClaim(io, names, outcome).catch(() => undefined)
    throw error
  }

  // Record before delivery. If local storage fails, keep the request visible to the queue.
  if (outcome.removed.includes(names.requested) && after.includes(names.requested)) {
    let withdraw
    try {
      withdraw = options.recordRetry?.()
    } catch (error) {
      await io.add([names.requested])
      throw error
    }
    try {
      await io.add([names.requested])
    } catch (error) {
      withdraw?.()
      throw error
    }
  }
  return true
}

/** A reply-only assessment leaves the check run intact and declines a busy pull request. */
export async function claimReplies(
  io: LabelIo,
  names: LabelNames,
  options: ClaimChecks,
): Promise<ClaimOutcome> {
  const labels = await io.labels()
  const busy = [names.requested, names.processing, names.held].filter((name) =>
    labels.includes(name),
  )
  if (busy.length > 0) {
    return { claimed: false, reason: `the pull request carries ${busy.join(', ')}`, labels }
  }
  // Nothing is removed, so a failing swap has added nothing to give back.
  const outcome = await swap(io, [names.processing], [])
  const lost = await claimLost(io, names, outcome, options)
  if (lost) return { claimed: false, reason: 'claim lost', labels: await io.labels() }
  return { claimed: true, ...outcome }
}

/** Gives a re-assessment's claim back: the in-progress label goes off; a request or hold placed meanwhile stays. */
export async function releaseReplies(io: LabelIo, names: LabelNames) {
  return swap(io, [], [names.processing])
}

// Remove in-progress before re-adding the request so wait sees a free pull request.
export async function requeue(io: LabelIo, names: LabelNames) {
  const before = await io.labels()
  const removed = [names.processing, names.held].filter((name) => before.includes(name))
  for (const name of removed) await io.remove(name)
  if (before.includes(names.requested)) await io.remove(names.requested)
  // The labels are already off, so a failed add leaves the pull request with none: try once more,
  // then say so plainly.
  try {
    await io.add([names.requested])
  } catch {
    await io.add([names.requested]).catch((error: unknown) => {
      throw new Error(
        `the request label could not be added back, so the pull request has no ${names.requested} label and needs a person: ${(error as Error).message}`,
        { cause: error },
      )
    })
  }
  return { added: [names.requested], removed }
}

export class LostClaimReleaseError extends Error {}

export async function releaseLostClaim(io: LabelIo, names: LabelNames) {
  try {
    await io.remove(names.processing)
  } catch (cause) {
    throw new LostClaimReleaseError(
      `Could not remove ${names.processing} after losing the claim. Check the labels before retrying.`,
      { cause },
    )
  }
}

/** A follow-up owns in-progress. A new hold releases that claim and leaves any request intact. */
export async function keepClaim(io: LabelIo, names: LabelNames, labels: readonly string[]) {
  if (!labels.includes(names.processing) || labels.includes(names.held)) {
    if (labels.includes(names.processing)) await releaseLostClaim(io, names)
    return {
      claimed: false,
      reason: 'claim lost',
      labels: labels.filter((name) => name !== names.processing),
    } satisfies ClaimOutcome
  }
  const outcome = await swap(io, [], labels.includes(names.requested) ? [names.requested] : [])
  return { claimed: true, ...outcome } satisfies ClaimOutcome
}

// A new request may be for the follow-up head. Only a hold or missing claim stops it.
// Labels carry no identity, so a concurrent claim on the same PR looks identical.
export async function claimHeld(io: LabelIo, names: LabelNames): Promise<boolean> {
  const after = await io.labels()
  return after.includes(names.processing) && !after.includes(names.held)
}
