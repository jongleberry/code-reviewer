import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { PluginInstall } from '../plugins.mts'
import { parseTargetFile, PLUGIN_TARGET, type ReviewTarget } from '../targets.mts'
import { listRuleSkillFiles } from './select-skills.mts'

/** The folder a rule skill keeps its check files in, beside its `SKILL.md`. */
export const REVIEW_CHECKS_DIR = 'review-checks'

export type PluginTargets = {
  /** The checks the installed `rulePlugins` declare, by identifier. */
  targets: ReviewTarget[]
  /** One line for each declaration that was skipped, naming the file and the reason. */
  ignored: string[]
}

/**
 * The targeted checks that the skills of the installed `rulePlugins` declare in
 * `<skill>/review-checks/<name>.md`, read from the plugin install like rule text and never from a
 * clone or the pull request. Each is named `<plugin>:<skill>:<name>`, and its `source` is shown to
 * the model, so it holds no install path: a run may be unable to read one. A declaration that
 * cannot be read or parsed is skipped and listed in `ignored`; it never stops a review.
 */
export function loadPluginTargets(
  installs: readonly PluginInstall[],
  rulePlugins: readonly string[],
): PluginTargets {
  const targets: ReviewTarget[] = []
  const ignored: string[] = []
  for (const skill of listRuleSkillFiles(installs, rulePlugins, [])) {
    const dir = join(dirname(skill.file), REVIEW_CHECKS_DIR)
    if (!existsSync(dir)) continue
    let names: string[]
    try {
      names = readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
        .map((entry) => entry.name)
        .sort()
    } catch (error) {
      ignored.push(`${dir}: could not be listed (${(error as Error).message}); ignored`)
      continue
    }
    const seen = new Set<string>()
    for (const fileName of names) {
      const file = join(dir, fileName)
      try {
        const parsed = parseTargetFile(readFileSync(file, 'utf8'), file)
        const name = `${skill.name}:${parsed.name}`
        if (!PLUGIN_TARGET.test(name))
          throw new Error(`${file}: "${name}" is not a valid check name`)
        if (seen.has(name)) throw new Error(`${file}: duplicate check name "${parsed.name}"`)
        seen.add(name)
        targets.push({
          ...parsed,
          name,
          source: `${skill.name} (${REVIEW_CHECKS_DIR}/${fileName})`,
        })
      } catch (error) {
        ignored.push(`${(error as Error).message}; ignored`)
      }
    }
  }
  return { targets: targets.sort((a, b) => a.name.localeCompare(b.name)), ignored }
}
