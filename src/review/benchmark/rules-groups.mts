import type { Usage } from './usage.mts'
import { describeStepFailure, StepFailure } from '../../harness/runner.mts'
import type { PillarOutput } from '../run/pillar-output.mts'
import { NOT_RAN, runInGroups } from './group-merge.mts'
import type { RulesGroupsMode } from './rules-groups-option.mts'
import { haikuGroups } from './rules-groups-haiku.mts'
import { addUsage } from './usage.mts'
import type { Exec } from './exec.mts'

/** The skills a mode runs together, in run order; a mode that cannot split them gives one group of all. */
export function splitSkills(
  mode: Exclude<RulesGroupsMode, 'haiku'>,
  chosen: readonly string[],
): string[][] {
  if (chosen.length < 2) return [[...chosen]]
  // Repository rules only, next to every selected skill.
  if (mode === 'source') return [[...chosen], []]
  if (mode === 'skill') return chosen.map((name) => [name])
  const plugins = new Map<string, string[]>()
  for (const name of chosen) {
    const plugin = name.split(':')[0] as string
    plugins.set(plugin, [...(plugins.get(plugin) ?? []), name])
  }
  return [...plugins.values()]
}

/**
 * Runs the `rules` pillar once per group, each with only that group's skills, and merges the
 * answers into the case's one result. `spent` is what choosing the groups cost; it is added to
 * the result's usage, and to a failure's, so the case is charged for it either way.
 */
export async function runRulesGroups<Output extends PillarOutput>(
  groups: readonly (readonly string[])[],
  spent: Usage | null,
  run: (selected: string[], repoOnly: boolean) => Promise<Output>,
): Promise<PillarOutput | Output> {
  const result = runInGroups(groups, (group) =>
    run([...group], groups.length > 1 && group.length === 0),
  )
  if (spent === null) return result
  try {
    const merged = await result
    return { ...merged, usage: addUsage(merged.usage, spent) as Usage }
  } catch (error) {
    const failure = describeStepFailure(error)
    throw new StepFailure(
      failure.message,
      addUsage(failure.usage, spent),
      failure.ran ?? NOT_RAN,
      error,
    )
  }
}

/**
 * The groups one case's `rules` pass runs in, and what choosing them cost. Fewer than two selected
 * skills is one run in every mode, with no grouping call.
 */
export async function planRulesGroups(
  mode: RulesGroupsMode,
  chosen: readonly string[],
  where: { cwd: string; settings: object | undefined; label: string },
  deps: { exec: Exec; log(line: string): void },
): Promise<{ groups: string[][]; usage: Usage | null }> {
  if (mode === 'haiku' && chosen.length > 1) return haikuGroups(chosen, where, deps)
  return { groups: splitSkills(mode === 'haiku' ? 'source' : mode, chosen), usage: null }
}

/** A run with no Skill tool and no excerpts line, so no plugin rule reaches it; repository rules stay. */
export function repositoryOnly<Run extends { skills: boolean }>(run: Run): Run {
  const copy: Run & { excerpts?: unknown } = { ...run, skills: false }
  delete copy.excerpts
  return copy
}
