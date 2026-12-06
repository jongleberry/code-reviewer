import { COVERAGE_PILLAR } from '../coverage.mts'
import type { Pillar } from '../pillar-name.mts'
import type { EvalCase, ExpectedFinding } from './cases.mts'

/** The pillar that is the comparison arm of a coverage case: the one that would normally have opened its file. */
export const COMPARISON_PILLAR: Pillar = 'correctness'

/**
 * Whether a case exercises one pillar: never a focus-only case. The coverage pass runs only the
 * cases that declare `coverageFiles` (positive or negative), and the comparison pillar runs them too.
 * Any other pillar runs its positives and every negative.
 */
export function appliesToPillar(item: EvalCase, pillar: Pillar): boolean {
  if (item.focusOnly === true) return false
  if (item.coverageFiles !== undefined && pillar === COMPARISON_PILLAR) return true
  if (pillar === COVERAGE_PILLAR) return item.coverageFiles !== undefined
  return item.kind === 'negative' || item.expected.some((entry) => entry.pillar === pillar)
}

/** The findings a case expects of one pillar; the comparison arm is graded on the coverage finding. */
export function expectedFor(item: EvalCase, pillar: Pillar): ExpectedFinding[] {
  const arm = item.coverageFiles !== undefined && pillar === COMPARISON_PILLAR
  return item.expected.filter(
    (entry) => entry.pillar === pillar || (arm && entry.pillar === COVERAGE_PILLAR),
  )
}
