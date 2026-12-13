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
    ...(toolsUnenforced ? { toolsUnenforced } : {}),
    ...(webOmitted ? { webOmitted } : {}),
    ...(shellPrefixesUnenforced ? { shellPrefixesUnenforced } : {}),
    ...(failure.kind === 'usage_limit' ? { usageLimit: true as const } : {}),
  }
}
