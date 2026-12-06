import { COVERAGE_PILLAR } from './coverage.mts'
import { extraPillar, PILLARS, type Pillar } from './pillar-name.mts'

/** The pillar name of the finding the guard step raises. Reserved: a config may not use it. */
export const GUARD_PILLAR = extraPillar('guard')

/** The guard step's turn cap: it looks for one existing check and stops. */
export const GUARD_MAX_TURNS = 15

/** The names `bench` and `bench-verifier` accept as a pillar: the built-in ones, the guard step and the coverage pass. */
export const BENCH_PILLARS: readonly Pillar[] = [...PILLARS, GUARD_PILLAR, COVERAGE_PILLAR]

/**
 * The guard step runs on a full review whose plan includes the design pillar: a plan that leaves
 * design out (a config that disables it, a light review) has no design-level scope for it either.
 */
export const guardApplies = (
  mode: 'light' | 'full',
  pillars: ReadonlyArray<{ pillar: Pillar }>,
): boolean => mode === 'full' && pillars.some((entry) => entry.pillar === 'design')

/** The extra pillar names a verifier schema must allow for the findings it is given: the guard step and the coverage pass. */
export const plantedPillars = (findings: ReadonlyArray<{ pillar: string }>): Pillar[] =>
  [GUARD_PILLAR, COVERAGE_PILLAR].filter((name) => findings.some((found) => found.pillar === name))
