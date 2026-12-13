import type { StepRequest } from '../../harness/runner.mts'
import { EFFORT } from '../../harness/types.mts'
import { GUARD_MAX_TURNS, GUARD_PILLAR } from '../guard.mts'
import { stepKeys } from '../models.mts'
import { attemptPillar } from './pillar-attempts.mts'
import { pillarCapabilities } from './pillar-capabilities.mts'
import { parsePillarOutput } from './pillar-output.mts'
import { buildPillarRunPrompt, pillarSystem } from './pillar-prompt.mts'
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
      text: input.runText,
      run: input.run,
      contextFile: input.contextFile,
      skills: [],
      pillarText: input.readPillar(GUARD_PILLAR),
    }),
    system: pillarSystem(input.contract),
    label: 'Guard run',
    maxTurns: GUARD_MAX_TURNS,
    schema: PILLAR_OUTPUT_SCHEMA,
    can: pillarCapabilities(GUARD_PILLAR),
    cwd: input.tree,
    timeoutMs: RUN_TIMEOUT_MS,
    effort: EFFORT[input.mode],
    contextFile: input.contextFile,
    addDirs: [input.run.out],
    transcript: true,
    ...(input.settings === undefined ? {} : { settings: input.settings }),
  }
  const { result, parsed } = await attemptPillar({
    pillar: GUARD_PILLAR,
    model: 'sonnet',
    step: { keys: stepKeys(`pillar.${GUARD_PILLAR}`), fallback: 'medium' },
    request,
    models: input.models,
    exec: input.exec,
    attempts: 1,
    parse: (run) => parsePillarOutput(run, GUARD_PILLAR),
  })
  return parsed === undefined ? result : { ...result, findings: parsed.findings.slice(0, 1) }
}
