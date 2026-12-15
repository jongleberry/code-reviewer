import { checkedFriction, frictionRows, type FrictionRow } from '../friction.mts'
import type { PillarResult } from './types.mts'
import type { ReviewVerifierOutput } from './verify-output.mts'

/** What preparation and model steps reported about the reviewer itself; never posted. Absent when none did, the normal case. */
export type ReportFriction = { friction?: FrictionRow[] }

export function reportFriction(
  pillars: readonly PillarResult[],
  output: ReviewVerifierOutput | undefined,
  linkedWarnings: readonly string[] = [],
): ReportFriction {
  const friction = frictionRows([
    {
      step: 'prepare',
      friction: checkedFriction(linkedWarnings.map((what) => ({ kind: 'missing-context', what }))),
    },
    ...pillars.map((result) => ({ step: `pillar:${result.pillar}`, friction: result.friction })),
    { step: 'verifier', friction: output?.friction },
  ])
  return friction.length === 0 ? {} : { friction }
}

export function renderIncompleteRules(paths: readonly string[] = []): string[] {
  if (!paths.length) return []
  return [
    '**Review rules were incomplete.** Could not read the following files.',
    paths.map((path) => `    ${JSON.stringify(path)}`).join('\n'),
  ]
}
