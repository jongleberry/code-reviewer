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
