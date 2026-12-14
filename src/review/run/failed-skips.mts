import { COVERAGE_PILLAR } from '../coverage.mts'
import { GUARD_PILLAR } from '../guard.mts'
import type { PillarResult } from './types.mts'

/**
 * The pillars that never answered, as `skipped` entries that are safe to post. The guard step is
 * never listed: a recommendation that did not arrive must not turn an approval into a comment. The
 * coverage pass is not listed here either: it names each failed subagent and its files itself.
 */
export function failedSkips(results: readonly PillarResult[]) {
  const answered = new Set(
    results.filter((result) => result.error === undefined).map((result) => result.pillar),
  )
  return results
    .filter(
      (result) =>
        result.error !== undefined &&
        !answered.has(result.pillar) &&
        (result.sample ?? 1) === 1 &&
        result.pillar !== GUARD_PILLAR &&
        result.pillar !== COVERAGE_PILLAR,
    )
    .map((result) => ({
      pillar: result.pillar,
      reason: `The run failed twice: ${(result.error as string).split('\n')[0]?.slice(0, 160)}`,
    }))
}
