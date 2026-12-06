import type { FollowUpContext } from './context.mts'
import type { ChangedFile } from './triggers.mts'

/**
 * The context with the base the diff was computed against. GitHub's `baseRefOid` and its line
 * count describe the stale base when the pull request was rebased onto a newer base branch, so
 * both come from the files listed against the effective base instead.
 */
export function withEffectiveBase(
  context: FollowUpContext,
  base: string | undefined,
  files: readonly ChangedFile[],
): FollowUpContext {
  if (base === undefined || base === context.baseSha) return context
  return { ...context, baseSha: base, lines: files.reduce((sum, file) => sum + file.lines, 0) }
}

/**
 * The context of a same-head follow-up after a description change holds only while the pull
 * request's diff is the one the earlier review read: its recorded base (`reviewedBase`) must be
 * the base now. After a retarget, or when the earlier base is unknown, the change is not a
 * description-only one and the normal plan applies.
 */
export function withReviewedBase(
  context: FollowUpContext,
  reviewedBase: ((headSha: string) => string | undefined) | undefined,
): FollowUpContext {
  const { descriptionChanged, reviewedSha, ...rest } = context
  if (descriptionChanged !== true || reviewedBase?.(context.headSha) === context.baseSha) {
    return context
  }
  return { ...rest, reviewedSha }
}
