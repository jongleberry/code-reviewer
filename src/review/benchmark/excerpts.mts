import { join, resolve } from 'node:path'

import { buildContext, sectionsNamed } from '../context/build.mts'
import { renderContext } from '../context/render.mts'
import type { ExcerptsMode } from '../context/types.mts'
import { DEFAULT_RULE_PLUGINS, parsePluginInstalls } from '../plugins.mts'
import { listRuleSkillFiles } from '../run/select-skills.mts'
import { stageRuleSkills } from '../run/stage-skills.mts'
import type { Exec } from './exec.mts'
import type { RulesOverride } from './rules-dir.mts'
import { CONTEXT_DIR } from './snapshot-context.mts'

/** Where a pillar finds the excerpts, relative to the snapshot, as review's `review-context.md`. */
export const EXCERPTS_FILE = `${CONTEXT_DIR}/review-context.md`

type Deps = {
  exec: Exec
  readFile(path: string): string
  writeFile(path: string, text: string): void
}

/** Validates `--excerpts`; the arm needs the selected skills, so it cannot run without `--select`. */
export function parseExcerpts(
  value: string | undefined,
  select: boolean,
  noRules: boolean,
): ExcerptsMode | undefined {
  if (value === undefined) return undefined
  if (value !== 'alongside' && value !== 'replace')
    throw new Error('--excerpts must be alongside or replace.')
  if (!select || noRules)
    throw new Error('--excerpts needs --select and cannot be used with --no-rules.')
  return value
}

/**
 * Makes `bench --excerpts` build review's rule-excerpts section for the skills `--select` chose,
 * as `review` does, and write it to each snapshot. Its `Full skill` paths point at the copies of the
 * installed skills under `.review/rule-skills/` in the snapshot. Returns the writer for one case.
 */
export async function excerptWriter(
  mode: ExcerptsMode,
  deps: Deps,
  override?: RulesOverride,
): Promise<(dir: string, selected: readonly string[]) => Promise<void>> {
  const installs =
    override?.installs ??
    parsePluginInstalls(await deps.exec('claude', ['plugin', 'list', '--json']))
  const all = listRuleSkillFiles(installs, DEFAULT_RULE_PLUGINS)
  return async (dir, selected) => {
    // Copy the skills into the snapshot, as `review` copies them into its run directory: the
    // `Full skill` path then sits where a confined harness can read it, not in the plugin cache.
    // Every installed skill is copied, so a link from a selected skill to another one resolves.
    const staged = stageRuleSkills(
      all,
      // Absolute: the pillar runs inside the snapshot, so a relative `--out` would break the path.
      resolve(dir, CONTEXT_DIR),
      selected,
    )
    const skills = staged.filter((skill) => selected.includes(skill.name))
    // The rule-excerpts builder reads only `skills` and `excerpts`; the rest names no real pull request.
    const built = await buildContext(
      { repo: '', pr: 0, tree: dir, baseSha: '', headSha: '', out: dir, skills, excerpts: mode },
      { exec: deps.exec, readFile: async (path) => deps.readFile(path) },
      sectionsNamed(['rule-excerpts']),
    )
    // An empty build still gets a file, so both arms point at the same path.
    deps.writeFile(join(dir, EXCERPTS_FILE), renderContext(built))
  }
}
