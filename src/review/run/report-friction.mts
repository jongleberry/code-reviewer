import { frictionRows, type FrictionRow } from '../friction.mts'
import type { PillarResult } from './types.mts'
import type { ReviewVerifierOutput } from './verify-output.mts'

/** What the model steps reported about the reviewer itself; never posted. Absent when none did, the normal case. */
export type ReportFriction = { friction?: FrictionRow[] }

export function reportFriction(
  pillars: readonly PillarResult[],
  output: ReviewVerifierOutput | undefined,
): ReportFriction {
  const friction = frictionRows([
    ...pillars.map((result) => ({ step: `pillar:${result.pillar}`, friction: result.friction })),
    { step: 'verifier', friction: output?.friction },
  ])
  return friction.length === 0 ? {} : { friction }
}
