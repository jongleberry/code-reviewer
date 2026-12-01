import { readFileSync } from 'node:fs'

import { DEFAULT_RULE_PLUGINS, parsePluginInstalls } from '../plugins.mts'
import { RULE_QUOTE_PILLARS, ruleQuotesBlock } from '../run/rule-quotes.mts'
import { listRuleSkillFiles } from '../run/select-skills.mts'
import type { Exec } from './exec.mts'

/**
 * `bench --quote-rules`: the rule-text block a review gives a pillar, built from the skills the
 * selection step chose. Empty for a pillar that is not given one (the `rules` pillar loads skills).
 */
export async function ruleQuoter(deps: {
  exec: Exec
}): Promise<(pillar: string, pillarText: string, selected: readonly string[]) => string[]> {
  const installs = parsePluginInstalls(await deps.exec('claude', ['plugin', 'list', '--json']))
  const all = listRuleSkillFiles(installs, DEFAULT_RULE_PLUGINS)
  return (pillar, pillarText, selected) =>
    RULE_QUOTE_PILLARS.includes(pillar)
      ? ruleQuotesBlock({
          pillarText,
          skills: all.filter((skill) => selected.includes(skill.name)),
          readFile: (path) => readFileSync(path, 'utf8'),
        })
      : []
}
