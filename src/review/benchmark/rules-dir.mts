import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { DEFAULT_RULE_PLUGINS, type PluginInstall } from '../plugins.mts'
import { otherHarness } from './harness-option.mts'

/**
 * The rule plugins `--rules-dir` supplies in place of the installed ones: where each lives, as an
 * install for selection, targets and excerpts, and the directories Claude is given with
 * `--plugin-dir` so the Skill tool loads their bodies.
 */
export type RulesOverride = { dir: string; installs: PluginInstall[]; pluginDirs: string[] }

/** The plugin's name: `name` in `.claude-plugin/plugin.json` when it has one, else its folder's name. */
function pluginName(path: string, folder: string): string {
  const manifest = join(path, '.claude-plugin', 'plugin.json')
  if (!existsSync(manifest)) return folder
  let parsed: { name?: unknown }
  try {
    parsed = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: unknown }
  } catch (error) {
    throw new Error(`--rules-dir: ${manifest} is not valid JSON: ${(error as Error).message}`, {
      cause: error,
    })
  }
  return typeof parsed.name === 'string' ? parsed.name : folder
}

/**
 * Reads a `--rules-dir`: plugin folders laid out like a ratchet-stack checkout
 * (`<dir>/plugins/<plugin>/skills/<skill>/SKILL.md`, or `<dir>/<plugin>/skills/...`). Only the
 * default rule plugins count. A directory holding none is an error, so a typo never runs a bench
 * on no rules.
 */
export function loadRulesDir(dir: string): RulesOverride {
  const absolute = resolve(dir)
  if (!existsSync(absolute)) throw new Error(`--rules-dir ${dir} does not exist.`)
  const nested = join(absolute, 'plugins')
  const root = existsSync(nested) ? nested : absolute
  const installs: PluginInstall[] = []
  for (const entry of readdirSync(root, { withFileTypes: true }).toSorted((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const path = join(root, entry.name)
    if (!existsSync(join(path, 'skills'))) continue
    const name = pluginName(path, entry.name)
    if (DEFAULT_RULE_PLUGINS.includes(name)) installs.push({ name, installPath: path })
  }
  if (installs.length === 0)
    throw new Error(
      `--rules-dir ${dir} holds no rule plugins: expected ${DEFAULT_RULE_PLUGINS.join(', ')} with a skills folder under ${root}.`,
    )
  return { dir: absolute, installs, pluginDirs: installs.map((install) => install.installPath) }
}

/**
 * Reads `--rules-dir` for a benchmark command, or undefined without the flag. An override run is
 * an experiment, so it is refused with `--record` (and `--no-rules`, which loads no plugin).
 */
export function rulesOverride(
  command: string,
  values: { 'rules-dir'?: string; record?: string; 'no-rules'?: boolean; harness?: string },
): RulesOverride | undefined {
  const dir = values['rules-dir']
  if (dir === undefined) return undefined
  if (values.record !== undefined)
    throw new Error(
      `${command} --rules-dir cannot be combined with --record: an override run is an experiment and is never recorded in results.json.`,
    )
  if (values['no-rules'] === true)
    throw new Error(`${command} --rules-dir cannot be combined with --no-rules: no rules load.`)
  if (otherHarness(values.harness) !== undefined)
    throw new Error(`${command} --rules-dir needs --harness claude: only Claude loads plugins.`)
  return loadRulesDir(dir)
}

/** The plugin labels a run records: each overriding plugin and the directory it was read from. */
export function overrideLabels(override: RulesOverride): string[] {
  return override.installs.map((install) => `${install.name} override ${install.installPath}`)
}

/** The summary line that stops an override row passing for a normal one. */
export function rulesDirNote(dir: string): string {
  return `Rules override: the rule skills came from ${dir}, not the installed plugins. This is an experiment, so these rows are never recorded and are not comparable with normal rows.`
}

/**
 * Stops scoring results that came from different rule sources (the installed plugins, or another
 * `--rules-dir`), which one override summary would pool into a single arm. `dirs` holds one entry
 * per scored result: its `rulesDir`, or undefined for the installed plugins.
 */
export function assertOneRulesSource(where: string, dirs: ReadonlyArray<string | undefined>): void {
  const sources = new Set(dirs)
  if (sources.size > 1)
    throw new Error(
      `${where} hold results from different rule sources (${[...sources].map((dir) => dir ?? 'installed plugins').join(', ')}). Score one source per --out, or rerun every case.`,
    )
}
