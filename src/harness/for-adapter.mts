import { harness as claude } from './claude.mts'
import type { StepRequest } from './runner.mts'
import type { Candidate, Harness, HarnessRun } from './types.mts'

/** Prepare optional offline and analysis grants separately for each candidate. */
export function forAdapter(
  request: StepRequest,
  adapter: Harness,
  candidate: Candidate,
): HarnessRun {
  const { model, readsOutsideCheckout: reads } = candidate
  const { analysis, system, offlinePrompt, withoutSkillTool, ...base } = request
  const unsystemed =
    adapter.offline && offlinePrompt && base.can.web.length > 0
      ? {
          ...base,
          prompt: offlinePrompt(),
          can: adapter.readToolsOnly ? base.can : { ...base.can, web: [] },
        }
      : base
  if (adapter !== claude && request.can.skills && withoutSkillTool !== undefined) {
    unsystemed.prompt += `\n\n${withoutSkillTool}`
  }
  const plain: HarnessRun = {
    ...unsystemed,
    ...(system === undefined
      ? {}
      : adapter.takesSystem
        ? { system }
        : { prompt: `${system}\n\n${unsystemed.prompt}` }),
    model,
    ...(reads === true ? { readsOutsideCheckout: true } : {}),
  }
  if (analysis === undefined || adapter.readToolsOnly) return plain
  const granted: HarnessRun = {
    ...plain,
    prompt: `${plain.prompt}\n\n${analysis.section}`,
    can: {
      ...plain.can,
      readOnlyShell: analysis.readOnlyShell === true && plain.can.shell.length === 0,
      shell: [...plain.can.shell, ...analysis.commands],
    },
  }
  try {
    adapter.assertCan?.(granted)
  } catch {
    // `assertCan` throws nothing but a refusal.
    return plain
  }
  return granted
}
