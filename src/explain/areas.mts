import { asRecord, asString, type Json } from '../tracker/json.mts'

/** The steps a report says were reviewed, and those the completion pass did not finish for. */
export function areasOf(
  pillars: readonly Json[],
  incomplete: unknown,
): { reviewedAreas: string[]; cutOffAreas: string[] } {
  // A recovered step is under `incomplete.recovered`, so it counts as reviewed.
  const reasons = asRecord(incomplete).reasons
  const unfinished = new Set(
    (Array.isArray(reasons) ? reasons.map(asRecord) : []).flatMap(({ pillar, kind }) =>
      kind === 'timeout' || kind === 'unfinished' ? [pillar] : [],
    ),
  )
  const reviewedAreas: string[] = []
  const cutOffAreas: string[] = []
  // A step that failed is listed with the skipped ones, not here.
  for (const { pillar } of pillars.filter((area) => area.error === undefined)) {
    const areas = unfinished.has(pillar) ? cutOffAreas : reviewedAreas
    areas.push(asString(pillar) ?? 'unknown')
  }
  return { reviewedAreas, cutOffAreas }
}
