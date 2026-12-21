import type { PillarResult } from './types.mts'

/** Why a review may not have seen all of its input: a pillar's input was cut, a pillar never answered in time, or a pillar said it did not review every patch. */
export type IncompleteReason = {
  pillar: string
  kind: 'too-large' | 'timeout' | 'unfinished'
  detail: string
}

/** What `report.json` says when the review is incomplete; absent when no pillar reported either. */
export type ReportIncomplete = { incomplete?: { reasons: IncompleteReason[] } }

/** The most unread patches a hold names; the orchestrator reads only what was cut off, not the whole change. */
export const UNREAD_PATCHES_MAX = 20

/** The lines a hold carries: each reason, then the patches left unread (bounded). Empty when the review is complete. */
export function reasonLines(
  incomplete: ReportIncomplete['incomplete'],
  unreadPatches: readonly string[],
): string[] {
  if (incomplete === undefined) return []
  const patches = unreadPatches.slice(0, UNREAD_PATCHES_MAX)
  return [
    ...incomplete.reasons.map(({ pillar, kind, detail }) => `${pillar} ${kind}: ${detail}`),
    ...(patches.length === 0
      ? []
      : [`unread patches (${patches.length} of ${unreadPatches.length}): ${patches.join(', ')}`]),
  ]
}

/**
 * The reasons the review may be incomplete, from facts a pillar's run shows: it reported
 * truncated input as `too-large` friction, said itself it did not finish (`unfinished`, from its `complete: false`), or a call of it ended on a harness timeout (`timedOut`, kept through the coverage and focus merges; a retry that recovered leaves none). Not a count of files
 * read: an agent sees a file in many ways, so reads say nothing about completeness.
 *
 * An incomplete review changes no verdict. `run` holds it with the built-in `incomplete` rule
 * (`run/hold.mts`) for the review-loop orchestrator, which reads what was cut off and posts it.
 */
export function reportIncomplete(pillars: readonly PillarResult[]): ReportIncomplete {
  const reasons = pillars.flatMap((result): IncompleteReason[] => [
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
  return reasons.length === 0 ? {} : { incomplete: { reasons } }
}

/** The first line of an error, bounded, as a timeout reason's detail. */
export const firstLine = (text: string): string => (text.split('\n')[0] as string).slice(0, 160)
