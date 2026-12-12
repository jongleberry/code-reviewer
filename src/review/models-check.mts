import { candidatesFor, DEFAULT_STEPS, resolveModelPlan, STEP_NAMES, stepKeys } from './models.mts'
import type { ModelConfig, Tier } from './models.mts'
import { stepProblems } from './step-check.mts'

/**
 * What a `models` config would make a step unable to run, each step resolved as the runner will
 * resolve it (its own list, then its tier, then the default tier).
 */
export function modelConfigProblems(config: ModelConfig): string[] {
  const plan = resolveModelPlan(config)
  // The service and its models can come from different machine files.
  const steps = new Set(STEP_NAMES)
  steps.delete('learnings')
  const found = [...steps].flatMap((step) =>
    stepProblems(
      step,
      candidatesFor(plan, stepKeys(step), (DEFAULT_STEPS[step] ?? DEFAULT_STEPS.pillars) as Tier),
      // A tier can carry a free model into a step that bars it, so the problem names the key to set.
      `; set models.steps.${step} to a paid model`,
    ),
  )
  return [...new Set(found)]
}

/** Check the optional step only where both settings apply. */
export function learningsProblems(config: ModelConfig, file: string): string[] {
  const list = candidatesFor(resolveModelPlan(config), ['learnings'], 'small')
  return stepProblems('learnings', list).map((problem) => `${file} models: ${problem}`)
}
