import { GUARD_PILLAR } from '../guard.mts'
import type { PillarResult } from './types.mts'

/** A part of the review a pillar did not do: its input or output was cut, it timed out or it never answered. */
export type IncompleteReason = {
  pillar: string
  kind: 'too-large' | 'timeout' | 'no-answer'
  detail: string
}

/** What `report.json` says when the review is incomplete; absent when no pillar had a gap. */
export type ReportIncomplete = { incomplete?: { reasons: IncompleteReason[] } }

/**
 * The reasons the review may be incomplete, from facts a pillar's run shows: it reported
 * truncated input as `too-large` friction, its transcript shows review input was probably cut and
 * not read again (`cutInput`, also `too-large`), or a call of it timed out (`timedOut`) or never
 * answered (`noAnswer`), all but the friction kept by `gaps` through the coverage and focus merges;
 * a retry that recovered leaves none. The guard only recommends a missing check, so its missing answer is no gap. Not
 * a count of files read: an agent sees a file in many ways, so reads say nothing about
 * completeness.
 *
 * An incomplete review changes no verdict. `run` holds it with the built-in `incomplete` rule
 * (`run/hold.mts`) for the review-loop orchestrator, which covers the gap and posts it.
 */
export function reportIncomplete(pillars: readonly PillarResult[]): ReportIncomplete {
  const reasons = pillars.flatMap((result): IncompleteReason[] => [
    ...(result.friction ?? [])
      .filter((entry) => entry.kind === 'too-large')
      .map((entry) => ({ pillar: result.pillar, kind: 'too-large' as const, detail: entry.what })),
    ...(result.cutInput ?? []).map((detail) => ({
      pillar: result.pillar,
      kind: 'too-large' as const,
      detail,
    })),
    ...(result.timedOut ?? []).map((detail) => ({
      pillar: result.pillar,
      kind: 'timeout' as const,
      detail,
    })),
    ...(result.pillar === GUARD_PILLAR ? [] : (result.noAnswer ?? [])).map((detail) => ({
      pillar: result.pillar,
      kind: 'no-answer' as const,
      detail,
    })),
  ])
  return reasons.length === 0 ? {} : { incomplete: { reasons } }
}

/** A reason as a hold and a sweep name it. */
export const reasonLine = ({ pillar, kind, detail }: IncompleteReason): string =>
  `${pillar} ${kind}: ${detail}`

/** The first line of an error, bounded, as a reason's detail. */
export const firstLine = (text: string): string => (text.split('\n')[0] as string).slice(0, 160)
