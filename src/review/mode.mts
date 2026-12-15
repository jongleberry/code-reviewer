import type { Effort } from './finding.mts'
import { authorReview, type AuthorReview } from './author-rules.mts'
import type { PlanInput } from './plan.mts'
import { DEFAULT_PLAN_VALUES } from './plan-settings.mts'
import { followUp, full, light, pushLight } from './follow-up.mts'
import type { LightPush } from './push-types.mts'
import { isGenerated, isLockfile, isSqlPath, isTestOrDocsOnly, isTestPath } from './triggers.mts'

export type Mode = 'skip' | 'approve' | 'light' | 'full'

export type ModeChoice = {
  mode: Mode
  effort: Effort
  /** The last reviewed SHA when only the diff since it is reviewed; null otherwise. */
  sinceSha: string | null
  /** The push kind when the light re-review covers merges or a rewrite instead of a diff since a SHA. */
  push?: LightPush
  /** `sinceSha` is the reviewed head of a rewritten history: the follow-up covers how the pull request's own diff changed, not `sinceSha..head`. */
  sinceRewritten?: true
  skipReason?: string
}

/**
 * The author rule that applies to this pull request: none once its commits are not all the rule
 * author's (`authorSuspended`).
 */
export function activeAuthorReview(input: PlanInput): AuthorReview | undefined {
  if (input.authorSuspended !== undefined) return undefined
  const { authors } = input.values ?? DEFAULT_PLAN_VALUES
  return authorReview(input.authorLogin, input.authorIsBot === true, authors)
}

/** Chooses skip, light, or full, and the effort the plan records for it. */
export function chooseMode(input: PlanInput, reasons: string[]): ModeChoice {
  const { context, requested } = input
  const values = input.values ?? DEFAULT_PLAN_VALUES
  const rule = activeAuthorReview(input)
  const who = input.authorLogin ?? 'the author'
  if (input.authorSuspended !== undefined) reasons.push(input.authorSuspended)
  const lockfilesOnly = input.paths.length > 0 && input.paths.every(isLockfile)
  const approve = rule === 'light' && lockfilesOnly
  if (rule === 'skip' || approve) {
    if (requested === undefined && approve) {
      reasons.push(
        'Dependabot pull request that changes only lockfiles: approved without a review.',
      )
      return { mode: 'approve', effort: 'low', sinceSha: null }
    }
    if (requested === undefined) {
      const skipReason = `Pull request by ${who}, whose plan.authors rule is skip: no review.`
      reasons.push(skipReason)
      return { mode: 'skip', effort: 'low', sinceSha: null, skipReason }
    }
    reasons.push(
      approve
        ? `Dependabot lockfile-only pull request: --effort ${requested} forces a review.`
        : `${who}'s plan.authors rule is skip: --effort ${requested} forces a review.`,
    )
  }
  if (requested !== undefined && requested !== 'low') return full(requested)
  if (context.reviewedSha !== null && context.reviewedSha === context.headSha) {
    // Only a description that changed since the last review gets here without `--effort`/`--force`
    // (a request on an unchanged, reviewed head is answered before the plan): the code is the same.
    if (context.descriptionChanged === true) {
      reasons.push(
        'The title or description changed since the last review and the code did not: light review to settle its open questions against the new description.',
      )
      return light(context.reviewedSha)
    }
  }
  if (context.reviewedSha !== null) return followUp(input, context.reviewedSha, reasons)
  // No posted review, but `prepare` measured the push against this machine's unposted one.
  if (input.push !== undefined) return pushLight(input.push.kind, reasons)
  if (requested === 'low') {
    reasons.push('No earlier review: high effort.')
    return full('high')
  }
  if (rule !== undefined) {
    reasons.push('Dependabot pull request: light review.')
    return light(null)
  }
  const handWritten = input.paths.filter((path) => !isGenerated(path, values.generatedPaths))
  // Before the docs-and-tests return: a configured SQL path may have a doc extension (`db/q.txt`).
  const sql = handWritten.filter((path) => !isTestPath(path) && isSqlPath(path, values.sqlPaths))
  if (sql.length > 0) {
    reasons.push(`The pull request changes SQL (${sql.slice(0, 3).join(', ')}): high effort.`)
    return full('high')
  }
  if (isTestOrDocsOnly(input.paths)) {
    reasons.push('Only docs and tests changed: light review.')
    return light(null)
  }
  const small = input.reviewableLines <= values.smallChangeLines
  if (small) {
    reasons.push(`Small pull request (${input.reviewableLines} reviewable lines): light review.`)
    return light(null)
  }
  return full('high')
}
