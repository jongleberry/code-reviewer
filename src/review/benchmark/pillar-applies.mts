import { COVERAGE_PILLAR } from '../coverage.mts'
import { ReviewError } from '../finding.mts'
import { BENCH_PILLARS } from '../guard.mts'
import type { Pillar } from '../pillar-name.mts'
import type { EvalCase, ExpectedFinding } from './cases.mts'

/** The pillar that is the comparison arm of a coverage case: the one that would normally have opened its file. */
export const COMPARISON_PILLAR: Pillar = 'correctness'

/** The pillars whose false alarms a negative case measures; left out, every pillar's. */
export type PillarsField = { pillars?: Pillar[] }

/** Parses a negative case's optional `pillars`: distinct pillar names, or `[]` for no pillar. */
export function parsePillars(raw: Record<string, unknown>, where: string): PillarsField {
  const { pillars } = raw
  if (pillars === undefined) return {}
  if (raw.kind !== 'negative')
    throw new ReviewError(
      `${where}: pillars is for a negative case; a positive one names them in expected`,
    )
  if (
    !Array.isArray(pillars) ||
    pillars.some((name) => !BENCH_PILLARS.includes(name)) ||
    new Set(pillars).size !== pillars.length
  )
    throw new ReviewError(
      `${where}: pillars must list distinct pillars of ${BENCH_PILLARS.join(', ')}`,
    )
  return { pillars: pillars as Pillar[] }
}

/**
 * Whether a case exercises one pillar: never a focus-only case. The coverage pass runs only the
 * cases that declare `coverageFiles` (positive or negative), and the comparison pillar runs them too.
 * Any other pillar runs its positives and every negative that does not name other `pillars`.
 */
export function appliesToPillar(item: EvalCase, pillar: Pillar): boolean {
  if (item.focusOnly === true) return false
  if (item.coverageFiles !== undefined && pillar === COMPARISON_PILLAR) return true
  if (pillar === COVERAGE_PILLAR) return item.coverageFiles !== undefined
  if (item.kind === 'negative') return item.pillars?.includes(pillar) ?? true
  return item.expected.some((entry) => entry.pillar === pillar)
}

/** The findings a case expects of one pillar; the comparison arm is graded on the coverage finding. */
export function expectedFor(item: EvalCase, pillar: Pillar): ExpectedFinding[] {
  const arm = item.coverageFiles !== undefined && pillar === COMPARISON_PILLAR
  return item.expected.filter(
    (entry) => entry.pillar === pillar || (arm && entry.pillar === COVERAGE_PILLAR),
  )
}
