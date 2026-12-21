import type { PillarResult } from './types.mts'

/** Why a review may not have seen all of its input: a pillar's input was cut, a pillar never answered in time, or a pillar said it did not review every patch. */
export type IncompleteReason = {
  pillar: string
  kind: 'too-large' | 'timeout' | 'unfinished'
  detail: string
}

/** What the completion pass settled: the pillars it finished, the reasons its own runs added, and the files still unread. */
export type CompletionOutcome = {
  /** Pillars whose cut-off the pass resolved; every reason of such a pillar moves to `recovered`. */
  recovered: string[]
  /** Reasons the pass's own runs reported (a read too large, a timeout); they stay in `reasons`. */
  added: IncompleteReason[]
  /** Changed files still unread after the pass; the posted review names them. */
  unread: string[]
}

/** What `report.json` says when a pillar was cut off; absent when none was. `recovered` keeps the original reasons the completion pass resolved. */
export type ReportIncomplete = {
  incomplete?: {
    reasons: IncompleteReason[]
    recovered?: IncompleteReason[]
    unread?: string[]
  }
}

/**
 * The reasons a pillar's run may not have seen all of its input, from facts its run shows: it
 * reported truncated input as `too-large` friction, said itself it did not finish (`unfinished`,
 * from its `complete: false`), or a call of it ended on a harness timeout (`timedOut`, kept
 * through the coverage and focus merges; a retry that recovered leaves none). Not a count of
 * files read: an agent sees a file in many ways, so reads say nothing about completeness.
 */
export function incompleteReasons(pillars: readonly PillarResult[]): IncompleteReason[] {
  return pillars.flatMap((result): IncompleteReason[] => [
    ...(result.friction ?? [])
      .filter((entry) => entry.kind === 'too-large')
      .map((entry) => ({ pillar: result.pillar, kind: 'too-large' as const, detail: entry.what })),
    ...(result.unfinished ?? []).map((detail) => ({
      pillar: result.pillar,
      kind: 'unfinished' as const,
      detail,
    })),
    ...(result.timedOut ?? []).map((detail) => ({
      pillar: result.pillar,
      kind: 'timeout' as const,
      detail,
    })),
  ])
}

/**
 * What `report.json` says of the cut-off: the reasons of `incompleteReasons`, split by what the
 * completion pass settled (`run/completion-step.mts`). A reason of a recovered pillar moves to
 * `recovered` with its text kept, so the loop can journal why the pillar was cut off. The review
 * is never held for it and its verdict never changes.
 */
export function reportIncomplete(
  pillars: readonly PillarResult[],
  completion?: CompletionOutcome,
): ReportIncomplete {
  const all = incompleteReasons(pillars)
  const settled = new Set(completion?.recovered ?? [])
  const recovered = all.filter((reason) => settled.has(reason.pillar))
  const reasons = [
    ...all.filter((reason) => !settled.has(reason.pillar)),
    ...(completion?.added ?? []),
  ]
  const unread = completion?.unread ?? []
  if (reasons.length === 0 && recovered.length === 0) return {}
  return {
    incomplete: {
      reasons,
      ...(recovered.length === 0 ? {} : { recovered }),
      ...(unread.length === 0 ? {} : { unread }),
    },
  }
}

/** The steps still cut off after the completion pass, by name: what the posted body says was not re-read. */
export function cutOffSteps(
  pillars: readonly PillarResult[],
  completion: CompletionOutcome,
): string[] {
  const reasons = reportIncomplete(pillars, completion).incomplete?.reasons ?? []
  return [...new Set(reasons.map((reason) => reason.pillar))]
}

/** The first line of an error, bounded, as a timeout reason's detail. */
export const firstLine = (text: string): string => (text.split('\n')[0] as string).slice(0, 160)
