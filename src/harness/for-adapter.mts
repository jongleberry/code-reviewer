import { resolve } from 'node:path'
import { harness as claude } from './claude.mts'
import type { StepRequest } from './runner.mts'
import type { Candidate, Harness, HarnessRun, HarnessResult } from './types.mts'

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

/** Only adapter-observed reads can supplement successful Skill calls. */
export function recordSkillReads(
  prepared: HarnessRun,
  adapter: Harness,
  result: HarnessResult,
): void {
  if (prepared.stagedSkills && prepared.transcript && adapter.name !== 'grok') {
    const loaded = new Set(result.skills)
    for (const path of result.reads) {
      const name = prepared.stagedSkills.get(resolve(prepared.cwd ?? process.cwd(), path))
      if (name) loaded.add(name)
    }
    result.skills = [...loaded]
  }
}
