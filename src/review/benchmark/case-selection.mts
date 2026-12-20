import { createHash } from 'node:crypto'
import { join } from 'node:path'

import { DEFAULT_RULE_PLUGINS, parsePluginInstalls } from '../plugins.mts'
import { listRuleSkills, selectSkills } from '../run/select-skills.mts'
import type { SkillChoice } from '../run/types.mts'
import type { EvalCase } from './cases.mts'
import type { Exec } from './exec.mts'
import { selectionText } from './selection-input.mts'
import type { RulesOverride } from './rules-dir.mts'
import type { Snapshot } from './snapshot.mts'

/** The real selection step and skill listing, replaceable in tests. */
export type SelectStep = { skills: typeof listRuleSkills; select: typeof selectSkills }

export const defaultSelectStep: SelectStep = { skills: listRuleSkills, select: selectSkills }

type SelectorDeps = {
  exec: Exec
  readFile(path: string): string
  writeFile(path: string, text: string): void
  exists(path: string): boolean
}

/**
 * Makes `bench --select` choose skills the way `review` does: one Haiku call per case over the
 * title, file index and diff excerpt. The choice is saved to `<out>/selection/<id>.json` and a
 * saved one is reused, so every pillar of a case, and a resumed run, sees the same skills.
 */
export async function caseSelector(
  out: string,
  settings: object | undefined,
  deps: SelectorDeps,
  step: SelectStep,
  override?: RulesOverride,
): Promise<(item: EvalCase, snapshot: Snapshot) => Promise<string[]>> {
  const skills = step.skills(
    override?.installs ??
      parsePluginInstalls(await deps.exec('claude', ['plugin', 'list', '--json'])),
    DEFAULT_RULE_PLUGINS,
  )
  // A saved choice is reused only for the catalog it was made from: wording edits and a switch to
  // or from `--rules-dir` change it, and the choice is then made again.
  const catalog = createHash('sha256')
    .update(
      JSON.stringify([skills.map(({ name, description }) => [name, description]), override?.dir]),
    )
    .digest('hex')
  return async (item, snapshot) => {
    const path = join(out, 'selection', `${item.id}.json`)
    if (deps.exists(path)) {
      const saved = JSON.parse(deps.readFile(path)) as SkillChoice & { catalog?: string }
      if (saved.catalog === catalog) return saved.selected
    }
    const choice = await step.select({
      ...selectionText(snapshot, (file) => deps.readFile(file)),
      skills,
      ...(settings === undefined ? {} : { settings }),
      exec: deps.exec,
      cwd: snapshot.dir,
    })
    deps.writeFile(path, `${JSON.stringify({ ...choice, catalog }, null, 2)}\n`)
    return choice.selected
  }
}
