import type { ReviewIo } from './github.mts'

/** Removes a stale `final-review:approved` label; run before every re-review. */
export async function revokeFinalApproval(io: ReviewIo): Promise<boolean> {
  if (!(await io.hasApprovalLabel())) return false
  await io.removeApprovalLabel()
  return true
}
