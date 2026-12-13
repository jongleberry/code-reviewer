import { isFreeModel } from '../harness/free-model.mts'
import { harnessNamed } from '../harness/registry.mts'
import { HarnessRefusal } from '../harness/refusal.mts'
import { NO_TOOLS, READ_ONLY, type Capabilities, type Candidate } from '../harness/types.mts'
import { HISTORY_COMMANDS } from './run/pillar-capabilities.mts'

/** Steps whose model must be one the owner pays for: a free model never judges findings or approves. */
const NO_FREE_STEPS: readonly string[] = ['verifier', 'verifier.light', 'replies']

/**
 * Capabilities a step always asks for, known from its key alone. Web hosts are not here: the correctness
 * and security pillars and the verifier get them only when `references` configures some, so an
 * adapter's refusal of those stays a run-time refusal.
 */
const FIXED: Readonly<Record<string, Capabilities>> = {
  select: NO_TOOLS,
  learnings: NO_TOOLS,
  'pillar.history': { ...READ_ONLY, shell: HISTORY_COMMANDS },
  evidence: { ...READ_ONLY, shell: ['configured command'] },
}

function refusal(candidate: Candidate, step: string, can: Capabilities): string | undefined {
  try {
    harnessNamed(candidate.harness)?.assertCan?.({
      prompt: '',
      label: step,
      model: candidate.model,
      readsOutsideCheckout: candidate.readsOutsideCheckout === true,
      maxTurns: 0,
      schema: {},
      can,
    })
  } catch (error) {
    // `assertCan` throws nothing but a refusal.
    return (error as HarnessRefusal).message
  }
  return undefined
}

/**
 * Why a step's candidate list can never run it: a free model on a step that bars them, or every
 * adapter refusing the fixed capabilities. A refusing candidate ahead of one that can
 * run is fine; the runner moves on. `fix` ends a free-model problem.
 */
export function stepProblems(
  step: string,
  list: readonly Candidate[],
  /** Appended to a free-model problem: what to change to fix it. */
  fix = '',
): string[] {
  const problems = NO_FREE_STEPS.includes(step)
    ? list
        .filter(({ model }) => isFreeModel(model))
        .map(({ model }) => `step "${step}" cannot use the free model "${model}"${fix}`)
    : []
  const can = FIXED[step]
  if (can !== undefined && list.length > 0) {
    const refusals = list.map((candidate) => refusal(candidate, step, can))
    if (refusals.every((reason) => reason !== undefined)) {
      problems.push(`step "${step}" has no candidate that can run it (${refusals.join('; ')})`)
    }
  }
  return problems
}
