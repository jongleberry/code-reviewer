import {
  describeStepFailure,
  ExhaustedStepFailure,
  type StepRan,
  type StepRequest,
  type StepRun,
} from '../../harness/runner.mts'
import type { Exec } from '../benchmark/exec.mts'
import { addUsage, type Usage } from '../benchmark/usage.mts'
import {
  DEFAULT_STEP_MODELS,
  runModelStep,
  type Candidate,
  type StepModels,
  type Tier,
} from '../models.mts'
import type { Model } from '../plan.mts'
import type { Pillar } from '../pillar-name.mts'
import { keepFallback } from './failed-steps.mts'
import { firstLine } from './incomplete.mts'
import { gaps } from './coverage-merge.mts'
import { joinedCommands, type PillarOutput } from './pillar-output.mts'
import type { FailedAttempt, PillarResult } from './types.mts'

export type PillarAttempt<T extends PillarOutput> = {
  pillar: Pillar
  /** The planned model, used for the record when no run answered. */
  model: Model
  step: { keys: readonly string[]; fallback: Tier }
  request: StepRequest
  models: StepModels | undefined
  exec: Exec
  /** How many times to try; 2 unless a step is a one-shot bonus. */
  attempts?: number
  /** Reads the run's answer; throws when it fails validation, which makes the attempt fail. */
  parse(run: StepRun): T
}

/**
 * Runs one pillar-shaped step, with one retry by default, since a model call can fail for reasons that do not
 * repeat. `parsed` is what `parse` returned; it is absent when both attempts failed.
 */
export async function attemptPillar<T extends PillarOutput>(
  input: PillarAttempt<T>,
): Promise<{ result: PillarResult; parsed?: T }> {
  const { pillar, model } = input
  const failedAttempts: FailedAttempt[] = []
  const stalls = new Set<Candidate>()
  let ran: StepRan | undefined
  let hung: string | undefined
  for (let attempt = 0; attempt < (input.attempts ?? 2); attempt += 1) {
    let reported: Usage | null = null
    try {
      const run = await runModelStep(
        input.models ?? DEFAULT_STEP_MODELS,
        input.step,
        input.request,
        input.exec,
        stalls,
      )
      ran = keepFallback(ran, run.ran)
      reported = addUsage(run.failedUsage, run.reportedUsage)
      const parsed = input.parse(run)
      const { findings, friction, skills, reads, searches, usage } = parsed
      const result = {
        pillar,
        model: run.ran.model,
        skills,
        reads,
        searches,
        ...joinedCommands([parsed]),
        ...gaps([parsed]),
        findings,
        ...(friction.length === 0 ? {} : { friction }),
        usage,
        failedAttempts,
        ran,
      }
      return { result, parsed }
    } catch (error) {
      const { message, usage, ran: failedRun } = describeStepFailure(error)
      if (failedRun) ran = keepFallback(ran, failedRun)
      hung = failedRun?.hungCommands ?? hung
      // A run that answered but failed validation still cost what its result event says.
      failedAttempts.push({ error: message, usage: usage ?? reported })
      if (error instanceof ExhaustedStepFailure) break
    }
  }
  const error = (failedAttempts.at(-1) as FailedAttempt).error
  // A hang on any attempt leaves the pillar cut off, even when a later one failed otherwise.
  const timedOut = hung ?? (ran?.failure === 'timeout' ? firstLine(error) : undefined)
  const result = {
    pillar,
    model: ran?.model ?? model,
    skills: [],
    findings: [],
    usage: null,
    error,
    failedAttempts,
    ...(timedOut === undefined ? { noAnswer: [firstLine(error)] } : { timedOut: [timedOut] }),
    ...(ran === undefined ? {} : { ran }),
  }
  return { result }
}
