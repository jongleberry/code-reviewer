import { describeStepFailure } from '../../harness/runner.mts'
import { NO_TOOLS } from '../../harness/types.mts'
import { DEFAULT_STEP_MODELS, runModelStep } from '../models.mts'
import { SELECT_TIMEOUT_MS } from '../run/types.mts'
import type { Exec } from './exec.mts'
import type { Usage } from './usage.mts'

/** The most groups the grouping call may make. */
export const MAX_GROUPS = 3

export const GROUPS_SCHEMA = {
  type: 'object',
  required: ['groups'],
  additionalProperties: false,
  properties: { groups: { type: 'array', items: { type: 'array', items: { type: 'string' } } } },
} as const

/** The grouping call's prompt over the selected skills; it holds no diff, as the topic is in the names. */
export function groupingPrompt(skills: readonly string[]): string {
  return [
    `Split these rule skills into at most ${MAX_GROUPS} groups by topic, so each group can be applied by one reviewer.`,
    'Keep each `no-mistakes-rules` skill in the same group as its closest `ratchet-*` counterpart, for example `no-mistakes-rules:typescript-rules` with `ratchet-code:typescript-authoring`.',
    'Put every skill in exactly one group, name no other skill, and leave no group empty.',
    `Answer with JSON: {"groups": [["plugin:skill", ...], ...]}.`,
    '',
    'Skills:',
    ...skills.map((name) => `- ${name}`),
  ].join('\n')
}

/** The groups when they partition `skills` exactly: every skill once, none invented, 1 to `MAX_GROUPS`, none empty. */
export function validGroups(answer: unknown, skills: readonly string[]): string[][] | undefined {
  if (!Array.isArray(answer) || answer.length === 0 || answer.length > MAX_GROUPS) return undefined
  const groups = answer as unknown[]
  if (!groups.every((group) => Array.isArray(group) && group.length > 0)) return undefined
  const names = (groups as unknown[][]).flat()
  const offered = new Set(skills)
  const exact =
    names.length === skills.length &&
    new Set(names).size === names.length &&
    names.every((name) => offered.has(name as string))
  return exact ? (groups as string[][]) : undefined
}

type Deps = { exec: Exec; log(line: string): void }

/**
 * One call on the selection step's model (a small one by default) that groups the selected
 * skills by topic. An answer that is not an exact partition, or a failed call, gives one group of
 * everything, and the log says so. The call's cost is returned either way.
 */
export async function haikuGroups(
  skills: readonly string[],
  where: { cwd: string; settings: object | undefined; label: string },
  deps: Deps,
): Promise<{ groups: string[][]; usage: Usage | null }> {
  const everything = [[...skills]]
  try {
    const { structured, usage } = await runModelStep(
      DEFAULT_STEP_MODELS,
      { keys: ['select'], fallback: 'small' },
      {
        prompt: groupingPrompt(skills),
        label: 'Rules grouping',
        maxTurns: 3,
        schema: GROUPS_SCHEMA,
        can: NO_TOOLS,
        cwd: where.cwd,
        timeoutMs: SELECT_TIMEOUT_MS,
        transcript: true,
        ...(where.settings === undefined ? {} : { settings: where.settings }),
      },
      deps.exec,
    )
    const groups = validGroups((structured as { groups?: unknown } | undefined)?.groups, skills)
    if (groups === undefined)
      deps.log(`rules-groups ${where.label}: invalid grouping, running one group`)
    return { groups: groups ?? everything, usage }
  } catch (error) {
    const { message, usage } = describeStepFailure(error)
    deps.log(`rules-groups ${where.label}: grouping failed (${message}), running one group`)
    return { groups: everything, usage }
  }
}
