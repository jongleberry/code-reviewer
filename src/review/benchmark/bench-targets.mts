import { DEFAULT_RULE_PLUGINS, parsePluginInstalls } from '../plugins.mts'
import { loadPluginTargets } from '../run/plugin-targets.mts'
import { defaultReferencesDir, loadTargets, type ReviewTarget } from '../targets.mts'
import type { BenchDeps } from './cli.mts'

/**
 * Every targeted check a benchmark case may name, from the same sources as a review: the built-in
 * ones in `<referencesDir>/targets/`, then those the installed `rulePlugins` declare (a
 * benchmark always uses `DEFAULT_RULE_PLUGINS`). When the plugins cannot be listed, only the
 * built-in checks are returned, and a case naming a plugin check fails to parse, naming it.
 */
export async function benchTargets(
  deps: Pick<BenchDeps, 'exec' | 'log'>,
  referencesDir = defaultReferencesDir(),
): Promise<ReviewTarget[]> {
  const builtIn = loadTargets(referencesDir)
  try {
    const installs = parsePluginInstalls(await deps.exec('claude', ['plugin', 'list', '--json']))
    const declared = loadPluginTargets(installs, DEFAULT_RULE_PLUGINS)
    for (const line of declared.ignored) deps.log(`targets: ${line}`)
    return [...builtIn, ...declared.targets]
  } catch (error) {
    deps.log(
      `targets: plugin checks not loaded: ${error instanceof Error ? error.message : String(error)}`,
    )
    return builtIn
  }
}
