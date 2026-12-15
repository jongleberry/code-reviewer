import { harnessNamed } from './registry.mts'
import type { HarnessFailureKind } from './failure-kind.mts'
import { HarnessRefusal } from './refusal.mts'
import type { Candidate, FailureClass } from './types.mts'

/** A configured candidate the step moved past, and the reason its answer was unavailable or unused. */
export type SkippedCandidate = {
  harness: string
  model: string
  why: string
  toolsUnenforced?: true
  webOmitted?: true
  shellPrefixesUnenforced?: true
  optedOut?: true
  failure?: HarnessFailureKind
  /** Set when the candidate was skipped for a usage limit; callers match on it, not on `why`. */
  usageLimit?: true
}

/** The record for `candidate`, which failed with `error` (class `failure`) and was moved past. */
export function skippedCandidate(
  {
    harness,
    model,
    toolsUnenforced,
    webOmitted,
    shellPrefixesUnenforced,
  }: Candidate &
    Pick<SkippedCandidate, 'toolsUnenforced' | 'webOmitted' | 'shellPrefixesUnenforced'>,
  error: unknown,
  failure: FailureClass,
  waited: boolean,
  kind: HarnessFailureKind | undefined,
): SkippedCandidate {
  const why =
    error instanceof HarnessRefusal
      ? `refused (${error.message})`
      : failure.kind === 'auth'
        ? 'auth'
        : failure.kind === 'usage_limit'
          ? 'usage limit'
          : waited
            ? `${failure.kind === 'rate_limited' ? 'rate limit' : 'overload'} wait budget spent`
            : (kind as HarnessFailureKind)
  return {
    harness,
    model,
    why,
    ...(kind === 'crash' ||
    kind === 'timeout' ||
    kind === 'unsupported_flag' ||
    kind === 'unparseable'
      ? { failure: kind }
      : {}),
    ...(toolsUnenforced ? { toolsUnenforced } : {}),
    ...(webOmitted ? { webOmitted } : {}),
    ...(shellPrefixesUnenforced ? { shellPrefixesUnenforced } : {}),
    ...(failure.kind === 'usage_limit' ? { usageLimit: true as const } : {}),
  }
}

/** Keep opt-outs in report order without counting them as attempts. If none can run, report the last refusal. */
export function* stepCandidates(candidates: readonly Candidate[], files: boolean) {
  let before: SkippedCandidate[] = []
  // A trailing opt-out must not replace the last runnable candidate's quota reset.
  const optOuts = candidates.map(
    ({ harness, model, readsOutsideCheckout }): SkippedCandidate | undefined =>
      !files && harnessNamed(harness)?.sandboxedShell && readsOutsideCheckout !== true
        ? {
            harness,
            model,
            why: `refused (${harness} requires readsOutsideCheckout: true)`,
            optedOut: true,
          }
        : undefined,
  )
  const lastEligible = optOuts.findLastIndex((skip) => skip === undefined)
  for (const [position, candidate] of candidates.entries()) {
    const optOut = optOuts[position]
    const last = position === lastEligible || position === candidates.length - 1
    if (optOut && !last) {
      before.push(optOut)
      continue
    }
    const after = last ? optOuts.slice(position + 1).filter((skip) => skip !== undefined) : []
    yield { candidate, last, optOut, before, after }
    before = []
  }
}
