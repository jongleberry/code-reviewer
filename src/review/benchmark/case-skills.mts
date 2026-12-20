import { DEFAULT_RULE_PLUGINS, type PluginInstall } from '../plugins.mts'
import { listRuleSkills } from '../run/select-skills.mts'
import type { ExpectedSkill } from './skills-score.mts'

type SkillCase = {
  id: string
  expectedSkills?: readonly ExpectedSkill[]
  unwantedSkills?: readonly string[]
}

/**
 * Stops a benchmark before any model call when a case names a skill that no installed rule plugin
 * provides (usually one that was renamed or removed), so a stale name never scores as a miss.
 */
export function assertCaseSkills(
  cases: readonly SkillCase[],
  skills: readonly string[],
  rulePlugins: readonly string[] = DEFAULT_RULE_PLUGINS,
): void {
  const installed = new Set(skills)
  const unknown = cases.flatMap((item) => [
    ...(item.expectedSkills ?? [])
      .flat()
      .map((skill) => ({ item, field: 'expectedSkills', skill })),
    ...(item.unwantedSkills ?? []).map((skill) => ({ item, field: 'unwantedSkills', skill })),
  ])
  const lines = unknown
    .filter(({ skill }) => !installed.has(skill))
    .map(
      ({ item, field, skill }) =>
        `case ${item.id}: ${field} names ${skill}, which no installed rule plugin provides.`,
    )
  if (lines.length > 0)
    throw new Error(
      `${lines.join('\n')}\nRename it in the case file, or install the plugin (${rulePlugins.join(', ')}).`,
    )
}

/** `assertCaseSkills` against the rule skills the plugin installs provide; an empty list is a successful listing with nothing installed, so every named skill is unknown. `undefined` means the installs could not be listed (or rules are off), so nothing can be checked and the run goes on. */
export function assertInstalledCaseSkills(
  cases: readonly SkillCase[],
  installs: readonly PluginInstall[] | undefined,
): void {
  if (installs === undefined) return
  const skills = listRuleSkills(installs, DEFAULT_RULE_PLUGINS).map((skill) => skill.name)
  assertCaseSkills(cases, skills)
}
