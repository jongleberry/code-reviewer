import { claimLost, type ClaimChecks } from './label-claim-steps.mts'
import type { ClaimOutcome, LabelIo } from './labels.mts'
import type { LabelNames } from './settings.mts'
import type { ReleaseOwner } from './reply-owner.mts'

type ReplyClaim = ClaimOutcome & ({ claimed: false } | { claimed: true; release: ReleaseOwner })

/** A reply-only assessment leaves the check run intact and declines a busy pull request. */
export async function claimReplies(
  io: LabelIo,
  names: LabelNames,
  options: ClaimChecks,
): Promise<ReplyClaim> {
  const labels = await io.labels()
  const blockers = [names.requested, names.processing, names.held]
  const busy = blockers.filter((name) => labels.includes(name))
  if (busy.length > 0)
    return { claimed: false, reason: `the pull request carries ${busy.join(', ')}`, labels }
  const before = await io.labels()
  if (blockers.some((name) => before.includes(name)))
    return { claimed: false, reason: 'claim lost', labels: before }
  const unlock = await io.add([names.processing], 'replies')
  if (!unlock) return { claimed: false, reason: 'claim lost', labels: await io.labels() }
  const outcome = { added: [names.processing], removed: [] }
  let lost
  try {
    lost = await claimLost(io, names, outcome, options)
  } catch (error) {
    await unlock().catch(() => undefined)
    throw error
  }
  if (lost) {
    await unlock()
    return { claimed: false, reason: 'claim lost', labels: await io.labels() }
  }
  let released = false
  return {
    claimed: true,
    ...outcome,
    async release() {
      if (released) return
      released = true
      try {
        await io.remove(names.processing)
      } catch (error) {
        await unlock().catch(() => undefined)
        throw error
      }
      await unlock()
    },
  }
}

export async function releaseReplies(claim: Extract<ReplyClaim, { claimed: true }>) {
  await claim.release()
}
