import type { Effort } from './finding.mts'
import type { ModeChoice } from './mode.mts'
import type { PlanInput } from './plan.mts'
import { DEFAULT_PLAN_VALUES } from './plan-settings.mts'
import type { LightPush } from './push-types.mts'
import { isSourcePath } from './triggers.mts'

export const full = (effort: Effort): ModeChoice => ({ mode: 'full', effort, sinceSha: null })
export const light = (sinceSha: string | null): ModeChoice => ({
  mode: 'light',
  effort: 'low',
  sinceSha,
})

export function pushLight(kind: LightPush, reasons: string[]): ModeChoice {
  reasons.push(
    kind === 'base-merges-only'
      ? 'The push since the earlier review only merges the base: light review of the merge resolutions and of what came in.'
      : "History was rewritten since the earlier review but the pull request's own change is the same: light review of the range-diff and of what came in.",
  )
  return { mode: 'light', effort: 'low', sinceSha: null, push: kind }
}

/**
 * The mode of a pull request this machine reviewed before. A diff since the reviewed SHA, or after
 * a rewrite the change to the pull request's own diff (`since.rewritten`), stays light when it is
 * small by the same thresholds; anything else is a full review at high effort, and the reason says why.
 */
export function followUp(input: PlanInput, reviewedSha: string, reasons: string[]): ModeChoice {
  const { since } = input
  const rewritten = since?.rewritten === true
  const escalate = (reason: string) => {
    reasons.push(`${reason} high effort.`)
    return full('high')
  }
  if (input.push !== undefined) return pushLight(input.push.kind, reasons)
  if (since?.unavailable !== undefined) {
    return escalate(
      rewritten
        ? `History was rewritten and the change to the pull request's own diff could not be computed (${since.unavailable}):`
        : `The patch since the reviewed SHA was unavailable (${since.unavailable}):`,
    )
  }
  if (since?.renames !== undefined) {
    return escalate(`The rewritten push renames files (${since.renames.slice(0, 3).join(', ')}):`)
  }
  if (since === undefined || (since.status !== 'ahead' && !rewritten)) {
    return escalate('The reviewed SHA is not an ancestor of the head:')
  }
  if (since.truncated === true) {
    return escalate('The diff since the reviewed SHA is too large to list:')
  }
  const changes = rewritten ? 'The rewritten push changes' : 'The new commits change'
  if (since.lines * 2 > input.reviewableLines) {
    return escalate(
      rewritten
        ? "The rewritten push changes more than half the pull request's own diff:"
        : 'New commits change more than half the pull request:',
    )
  }
  const { followUpSourceLines, generatedPaths, sqlInCode } = input.values ?? DEFAULT_PLAN_VALUES
  const code = sqlInCode ? (since.sqlInCode ?? []) : []
  if (code.length > 0) {
    return escalate(`${changes} SQL in ${code.slice(0, 3).join(', ')}:`)
  }
  const sourceLines = since.sourceLines ?? since.lines
  const source = since.paths.filter((path) => isSourcePath(path, generatedPaths))
  if (source.length > 0 && sourceLines > followUpSourceLines) {
    return escalate(
      `${changes} ${sourceLines} lines of source (${source.slice(0, 3).join(', ')}), more than ${followUpSourceLines}:`,
    )
  }
  if (!rewritten) {
    reasons.push('Follow-up after an earlier review: light review of the new commits.')
    return light(reviewedSha)
  }
  reasons.push(
    "History was rewritten and the pull request's own diff changed little: light review of that change.",
  )
  return { ...light(reviewedSha), sinceRewritten: true }
}
