import type { ClaimRetry } from '../review/requeue-record.mts'

export type LoopValues = {
  owner?: string | undefined
  repo?: string[] | undefined
  force?: boolean | undefined
  retry?: ClaimRetry
  /** Only an explicit abort can recover a stopped reply assessment. */
  recoverReplies?: boolean
  requeue?: boolean | undefined
  /** Internal to `run`: the claim is already held (a follow-up review); claim nothing, remove nothing. */
  ownClaim?: boolean | undefined
  /** Internal to `run`: the head a requeue gave up because it moved; absent for any other requeue. */
  recordHead?: string | null | undefined
  /** Internal to `run`: release the claim as a hold for a person. */
  hold?: boolean | undefined
  /** Internal to `run`: the head the claim covers, so the check run is never written on a moved head. */
  headSha?: string | undefined
  /** Why `skip` skips, or why `abort` drops or holds a review; the check run says it. */
  reason?: string | undefined
  out?: string | undefined
  effort?: string | undefined
  tree?: string | undefined
  clones?: string | undefined
  thread?: string[] | undefined
}
