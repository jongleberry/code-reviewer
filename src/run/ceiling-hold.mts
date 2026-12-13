import type { ReviewDeps } from '../cli/deps.mts'
import type { PullTarget } from '../review/index.mts'
import { release, writeExplain } from './finish.mts'
import { RUN_EXIT, runLine, type RunLine } from './output.mts'

/** The `held` entry of a review the cost ceiling stopped; it is not a configurable hold rule. */
export const COST_CEILING_HOLD = 'cost-ceiling'

/** The `held` entry of a pull request above GitHub's 300-file diff limit with no usable local diff. */
export const DIFF_TOO_LARGE_HOLD = 'diff-too-large'

/** Holds the pull request for a human: the claim is released with the held label set. */
async function holdFor(
  rule: string,
  pull: PullTarget,
  deps: ReviewDeps,
  base: Partial<RunLine>,
  summary: Record<string, unknown>,
  extra: Partial<RunLine>,
): Promise<RunLine> {
  const reason = summary.error as string
  const leftover = [
    summary.abortError as string | undefined,
    await release(pull, deps, 'hold', { reason, headSha: base.headSha }),
  ].filter((problem) => problem !== undefined)
  return runLine('held', RUN_EXIT.held, {
    ...base,
    held: [rule],
    reason,
    ...extra,
    problems: leftover,
    attention: [reason, ...leftover],
  })
}

/**
 * A review the cost ceiling stopped produced nothing to post. Holds the pull request for a human
 * the way a held review is held: the claim is released with the held label set, so it stays in
 * `queue` and no other machine claims it. The tracker row says `failed` with the ceiling reason, which `preflight`
 * reads, so a later `run` of this head is a no-op and nothing retries it at the same cost.
 */
export function holdAtCeiling(
  pull: PullTarget,
  deps: ReviewDeps,
  base: Partial<RunLine>,
  summary: Record<string, unknown>,
): Promise<RunLine> {
  return holdFor(COST_CEILING_HOLD, pull, deps, base, summary, {
    costUsd: summary.costUsd as number,
  })
}

/**
 * A pull request whose diff neither the checkout nor GitHub could give, because it is above
 * GitHub's 300-file limit, after the local diff was tried twice and failed both times. Retrying
 * the run cannot help, so it is held for a person; the reason names why the local diff failed.
 */
export function holdDiffTooLarge(
  pull: PullTarget,
  deps: ReviewDeps,
  base: Partial<RunLine>,
  summary: Record<string, unknown>,
): Promise<RunLine> {
  return holdFor(DIFF_TOO_LARGE_HOLD, pull, deps, base, summary, {})
}

export function holdSecret(
  pull: PullTarget,
  deps: ReviewDeps,
  base: Partial<RunLine>,
  error: string,
  out: string,
  postCommand: string,
): Promise<RunLine> {
  const explain = writeExplain(deps, out)
  return holdFor(
    'possible-secret',
    pull,
    deps,
    base,
    { error, abortError: explain.problem },
    { explainPath: explain.path, postCommand },
  )
}
