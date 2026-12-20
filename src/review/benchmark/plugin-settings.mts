import {
  DEFAULT_RULE_PLUGINS,
  parsePluginInstalls,
  parsePluginList,
  pluginLabels,
  pluginSettings,
  type Plugin,
  type PluginInstall,
} from '../plugins.mts'
import type { Exec } from './exec.mts'
import { overrideLabels, type RulesOverride } from './rules-dir.mts'

export type BenchPlugins = {
  /** Enabled plugins and versions, or each `--rules-dir` plugin and its path; `['unknown']` when they could not be listed. */
  labels: string[]
  /** The `--settings` object for the run, or undefined when the plugins could not be listed. */
  settings: object | undefined
  /** Every plugin off, for the judge, which needs none. */
  noPlugins: object | undefined
  /** Where to read rule skills: the enabled user-scope plugins, or the `--rules-dir` ones, which an override always supplies. Undefined only when the installed plugins could not be listed (an empty array is a successful listing with none). */
  installs: PluginInstall[] | undefined
  /** The `--plugin-dir` directories of a `--rules-dir` run; absent otherwise. */
  pluginDirs?: string[]
}

/**
 * Lists the enabled plugins once for a benchmark. A control run (`rules` false) records none and
 * switches every plugin off, so a score change can be traced to the rule plugins alone.
 */
export async function benchPlugins(
  exec: Exec,
  cwd: string,
  rules: boolean,
  log: (line: string) => void,
  override?: RulesOverride,
): Promise<BenchPlugins> {
  let listed: Plugin[]
  let installs: PluginInstall[]
  try {
    const stdout = await exec('claude', ['plugin', 'list', '--json'])
    listed = parsePluginList(stdout, cwd)
    installs = parsePluginInstalls(stdout)
  } catch (error) {
    // An override needs the listing to switch the installed rule plugins off, or both would load.
    if (override !== undefined) throw error
    log(`plugins: ${error instanceof Error ? error.message : String(error)}`)
    const labels = rules ? ['unknown'] : []
    return { labels, settings: undefined, noPlugins: undefined, installs: undefined }
  }
  // An override run turns every installed plugin off; Claude is handed the override plugins instead.
  const installed = override === undefined
  return {
    labels: rules ? (installed ? pluginLabels(listed) : overrideLabels(override)) : [],
    settings: pluginSettings(listed, DEFAULT_RULE_PLUGINS, rules && installed),
    noPlugins: pluginSettings(listed, DEFAULT_RULE_PLUGINS, false),
    installs: installed ? installs : override.installs,
    ...(installed || !rules ? {} : { pluginDirs: override.pluginDirs }),
  }
}
