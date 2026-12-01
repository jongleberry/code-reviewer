import { describeStepFailure, type StepRan, type StepRequest } from '../../harness/runner.mts'
import { EFFORT } from '../../harness/types.mts'
import { GUARD_MAX_TURNS, GUARD_PILLAR } from '../guard.mts'
import { DEFAULT_STEP_MODELS, runModelStep, stepKeys } from '../models.mts'
import { pillarCapabilities } from './pillar-capabilities.mts'
import { parsePillarOutput } from './pillar-output.mts'
import { buildPillarRunPrompt } from './pillar-prompt.mts'
import { PILLAR_OUTPUT_SCHEMA } from './pillar-schema.mts'
import type { PillarsInput } from './pillars.mts'
import { RUN_TIMEOUT_MS, type PillarResult } from './types.mts'

/**
 * Asks the one guard question in one bounded run: no retry, and at most one finding. The step is
 * a bonus recommendation, so a run that fails is recorded in its result and costs nothing else;
 * `failedSkips` never lists it, so the verdict does not change.
 */
export async function runGuard(input: PillarsInput): Promise<PillarResult> {
  const request: StepRequest = {
    prompt: buildPillarRunPrompt({
      contract: input.contract,
      run: input.run,
      contextFile: input.contextFile,
      skills: [],
      pillarText: input.readPillar(GUARD_PILLAR),
    }),
    label: 'Guard run',
    maxTurns: GUARD_MAX_TURNS,
    schema: PILLAR_OUTPUT_SCHEMA,
    can: pillarCapabilities(GUARD_PILLAR),
    cwd: input.tree,
    timeoutMs: RUN_TIMEOUT_MS,
    effort: EFFORT[input.mode],
    addDirs: [input.run.out],
    transcript: true,
    ...(input.settings === undefined ? {} : { settings: input.settings }),
  }
  // Set once the model has answered, so an answer that fails validation still names who gave it.
  let ran: StepRan | undefined
  try {
    const run = await runModelStep(
      input.models ?? DEFAULT_STEP_MODELS,
      { keys: stepKeys(`pillar.${GUARD_PILLAR}`), fallback: 'medium' },
      request,
      input.exec,
    )
    ran = run.ran
    const output = parsePillarOutput(run, GUARD_PILLAR)
    return {
      pillar: GUARD_PILLAR,
      model: run.ran.model,
      skills: output.skills,
      reads: output.reads,
      searches: output.searches,
      findings: output.findings.slice(0, 1),
      usage: output.usage,
      failedAttempts: [],
      ran,
    }
  } catch (error) {
    const { message, usage, ran: failedRun } = describeStepFailure(error)
    ran = failedRun ?? ran
    return {
      pillar: GUARD_PILLAR,
      model: ran?.model ?? 'sonnet',
      skills: [],
      findings: [],
      usage: null,
      error: message,
      failedAttempts: [{ error: message, usage }],
      ...(ran === undefined ? {} : { ran }),
    }
  }
}
