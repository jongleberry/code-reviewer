import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { describeStepFailure } from '../../harness/runner.mts'
import { allUsageLimited } from '../../harness/usage-limit.mts'
import { NO_TOOLS, READ_ONLY } from '../../harness/types.mts'
import type { Exec } from '../benchmark/exec.mts'
import { addUsage } from '../benchmark/usage.mts'
import { DEFAULT_STEP_MODELS, runModelStep, type StepModels } from '../models.mts'
import type { PluginInstall } from '../plugins.mts'
import { parseFrontmatter } from '../rules/collect.mts'
import {
  selectionRequest,
  type SelectionPromptInput,
  buildSelectionPrompt,
  SKILL_AND_TARGET_SELECTION_SCHEMA,
  SKILL_SELECTION_SCHEMA,
  TARGET_ONLY_SELECTION_SCHEMA,
  type RuleSkill,
} from './select-prompt.mts'
import { SELECT_TIMEOUT_MS, type SkillChoice } from './types.mts'

export {
  buildSelectionPrompt,
  SKILL_AND_TARGET_SELECTION_SCHEMA,
  SKILL_SELECTION_SCHEMA,
  TARGET_ONLY_SELECTION_SCHEMA,
  type RuleSkill,
}

/** The skills of the installed `rulePlugins`, from their `skills/<dir>/SKILL.md` frontmatter. */
export const listRuleSkills = (
  installs: readonly PluginInstall[],
  rulePlugins: readonly string[],
): RuleSkill[] =>
  listRuleSkillFiles(installs, rulePlugins).map(({ name, description }) => ({ name, description }))

/**
 * `listRuleSkills` with the absolute path of each SKILL.md. A SKILL.md that cannot be read throws,
 * unless `unreadable` is given: then it is skipped and a line naming it is added there.
 */
export function listRuleSkillFiles(
  installs: readonly PluginInstall[],
  rulePlugins: readonly string[],
  unreadable?: string[],
): (RuleSkill & { file: string })[] {
  const found: (RuleSkill & { file: string })[] = []
  for (const plugin of rulePlugins) {
    const install = installs.find((candidate) => candidate.name === plugin)
    const root = install === undefined ? '' : join(install.installPath, 'skills')
    if (!existsSync(root)) continue
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      const file = join(root, entry.name, 'SKILL.md')
      if (!entry.isDirectory() || !existsSync(file)) continue
      let text: string
      try {
        text = readFileSync(file, 'utf8')
      } catch (error) {
        if (unreadable === undefined) throw error
        unreadable.push(`${plugin}:${entry.name} could not be read: ${(error as Error).message}`)
        continue
      }
      const { name, description } = parseFrontmatter(text)
      found.push({
        name: `${plugin}:${name ?? entry.name}`,
        description: (description ?? '').replace(/\s+/gu, ' ').trim(),
        file,
      })
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name))
}

export type SelectionInput = SelectionPromptInput & {
  rulePlugins?: readonly string[]
  settings?: object
  models?: StepModels
  exec: Exec
  cwd: string
}

/**
 * Selects skills, targets and SQL effort as requested. Retry a failed call once.
 * With no decisions to make, skip the model call.
 */
export async function selectSkills(input: SelectionInput): Promise<SkillChoice> {
  const available = input.skills.length
  const offeredTargets = input.targets ?? []
  const targetsOnly = input.rulePlugins?.length === 0
  if (targetsOnly && offeredTargets.length === 0 && input.sql === undefined)
    return { selected: [], available, usage: null }
  if (!targetsOnly && available === 0) {
    return { selected: [], available, error: 'No rule skills are installed.', usage: null }
  }
  const first = await selectOnce(input, available, targetsOnly)
  // A usage limit has just failed every candidate; a second call would fail the same way.
  if (first.error === undefined || (first.ran !== undefined && allUsageLimited(first.ran)))
    return first
  const second = await selectOnce(input, available, targetsOnly)
  const result = { ...second, usage: addUsage(first.usage, second.usage) }
  if (!first.ran) return result
  if (!second.ran) return { ...result, ran: first.ran }
  // Keep the limitation on the attempt that ran with it, even if the retry changed harness.
  const { harness, model, failure, toolsUnenforced } = first.ran
  return {
    ...result,
    ran: {
      ...second.ran,
      waitedMs: first.ran.waitedMs + second.ran.waitedMs,
      skipped: [
        ...(first.ran.skipped ?? []),
        {
          harness,
          model,
          why: toolsUnenforced ? first.error : (failure ?? 'selection retried'),
          ...(toolsUnenforced ? { toolsUnenforced } : {}),
          ...(failure === 'usage_limit' ? { usageLimit: true as const } : {}),
        },
        ...(second.ran.skipped ?? []),
      ],
    },
  }
}

/** One call on the `select` step's small model, with scan access only for the SQL decision. */
async function selectOnce(
  input: SelectionInput,
  available: number,
  targetsOnly: boolean,
): Promise<SkillChoice> {
  const offeredTargets = input.targets ?? []
  const { prompt, schema, analysis } = selectionRequest(input, targetsOnly)
  try {
    const { structured, usage, ran } = await runModelStep(
      input.models ?? DEFAULT_STEP_MODELS,
      { keys: ['select'], fallback: 'small' },
      {
        prompt,
        label: 'Skill selection',
        // Allow a retry between reading the patch, scanning and answering.
        maxTurns: input.sql === undefined ? 3 : 4,
        schema,
        ...(input.sql === undefined
          ? { can: NO_TOOLS }
          : {
              can: READ_ONLY,
              analysis,
              addDirs: [dirname(input.sql.rules), dirname(input.sql.patch)],
            }),
        cwd: input.cwd,
        timeoutMs: SELECT_TIMEOUT_MS,
        transcript: true,
        ...(input.settings === undefined ? {} : { settings: input.settings }),
      },
      input.exec,
    )
    const answer = structured as
      | { sqlEffort?: unknown; skills?: unknown; targets?: unknown }
      | undefined
    const effort: Pick<SkillChoice, 'sqlEffort'> = {}
    if (input.sql !== undefined) {
      if (answer?.sqlEffort !== 'high' && answer?.sqlEffort !== 'keep')
        return { selected: [], available, error: 'No SQL effort returned.', usage, ran }
      effort.sqlEffort = answer.sqlEffort
    }
    const targetNames = new Set(offeredTargets.map((target) => target.name))
    const targets = Array.isArray(answer?.targets)
      ? [
          ...new Set(
            answer.targets.filter((name): name is string => targetNames.has(name as string)),
          ),
        ]
      : []
    if (targetsOnly) return { ...effort, selected: [], targets, available, usage, ran }
    if (!Array.isArray(answer?.skills)) {
      return { selected: [], available, error: 'No skills returned.', usage, ran }
    }
    const offered = new Set(input.skills.map((skill) => skill.name))
    const selected = [
      ...new Set(answer.skills.filter((name): name is string => offered.has(name as string))),
    ]
    return {
      ...effort,
      selected,
      ...(offeredTargets.length === 0 ? {} : { targets }),
      available,
      usage,
      ran,
    }
  } catch (error) {
    const { message, usage, ran } = describeStepFailure(error)
    return { selected: [], available, error: message, usage, ...(ran === undefined ? {} : { ran }) }
  }
}
