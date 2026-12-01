import { readFileSync } from 'node:fs'

import { pluginRoot } from '../plugin-root.mts'
import { parsePluginInstalls, parsePluginList } from '../review/plugins.mts'
import type { ReviewDeps } from './deps.mts'
import { readBuildInfo } from './stale-build.mts'

/** The default dependencies about Claude Code plugins: what is enabled, and which build runs. */
export function createPluginDeps(
  env: Record<string, string | undefined>,
): Pick<ReviewDeps, 'buildInfo' | 'listPlugins' | 'pluginInfo'> {
  return {
    buildInfo: () =>
      readBuildInfo({
        root: pluginRoot,
        readFile: (path) => readFileSync(path, 'utf8'),
        home: env.HOME ?? '',
      }),
    listPlugins: async () => {
      const { defaultExec } = await import('../review/benchmark/exec.mts')
      return parsePluginList(
        await defaultExec('claude', ['plugin', 'list', '--json']),
        process.cwd(),
      )
    },
    pluginInfo: async () => {
      const { defaultExec } = await import('../review/benchmark/exec.mts')
      const listed = await defaultExec('claude', ['plugin', 'list', '--json'])
      return {
        enabled: parsePluginList(listed, process.cwd()),
        installs: parsePluginInstalls(listed),
      }
    },
  }
}
