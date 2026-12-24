import type { TargetConfig } from '../review/rules/target-config.mts'
import type { ReviewDeps } from './deps.mts'
import { CONFIG_EXTENSIONS } from '../review/rules/config-files.mts'
import { UNKNOWN_KEY } from '../review/rules/unknown-key.mts'
import { staleBuildHint } from './stale-build.mts'

type ConfigSource = Pick<ReviewDeps, 'configs' | 'targetConfig' | 'buildInfo'>

/** The stale-build hint, or nothing when the running build cannot be found: the settings error stands alone. */
function hintFor(deps: ConfigSource): string {
  try {
    return ` ${staleBuildHint(deps.buildInfo())}`
  } catch {
    return ''
  }
}

/** Config problems that name the machine files of `scope` (`owner/name` or `owner`) or its owner, in lowercase compare. */
export function machineProblems(deps: Pick<ReviewDeps, 'configs'>, scope: string): string[] {
  const lower = scope.toLowerCase()
  const owner = lower.split('/')[0] as string
  return deps.configs().problems.filter((problem) => {
    const [file] = problem.toLowerCase().split(/[ :]/u, 1)
    return CONFIG_EXTENSIONS.some((ext) => file === `${owner}${ext}` || file === `${lower}${ext}`)
  })
}

/**
 * The one check every command that starts a review or acts on its labels runs before any work: a
 * problem in the machine files of this repository or its owner, or in the repository's own file
 * on its default branch, stops the command. Returns that file's parsed config for the caller.
 */
export async function requireValidConfig(deps: ConfigSource, repo: string): Promise<TargetConfig> {
  const target = await deps.targetConfig(repo)
  const problems = [...machineProblems(deps, repo), ...target.problems]
  if (problems.length > 0) {
    const stale = problems.some((problem) => problem.includes(UNKNOWN_KEY))
    const hint = stale ? hintFor(deps) : ''
    throw new Error(`settings invalid: ${problems.join('; ')}${hint}`)
  }
  return target
}
