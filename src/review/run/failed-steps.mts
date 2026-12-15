import { join } from 'node:path'

import type { StepRan } from '../../harness/runner.mts'
import { FAILED_STEPS_FILE } from '../../tracker/failures.mts'
import { writeJson } from './review-support.mts'

/** Keep a first-candidate failure when a later pass supplies the step's answer. */
export function keepFallback(previous: StepRan | undefined, current: StepRan): StepRan
export function keepFallback(
  previous: StepRan | undefined,
  current: StepRan | undefined,
): StepRan | undefined
export function keepFallback(previous: StepRan | undefined, current: StepRan | undefined) {
  const first = previous?.skipped?.[0]
  if (!first?.failure || current?.skipped?.[0]?.failure) return current
  if (!current) return previous
  return { ...current, skipped: [first, ...(current.skipped ?? [])] }
}

/**
 * A review that stops before its report is written has no `ran` list. Saves the steps of a review that is about to fail because of their harness, so the tracker can
 * count them. A step whose `ran` carries no harness failure is left out; nothing is written then.
 */
export function saveFailedSteps(
  out: string,
  steps: ReadonlyArray<{ step: string; ran: StepRan | undefined }>,
): void {
  const rows = steps.flatMap(({ step, ran }) =>
    !ran?.failure && !ran?.skipped?.[0]?.failure ? [] : [{ step, ...ran }],
  )
  if (rows.length > 0) writeJson(join(out, FAILED_STEPS_FILE), rows)
}
