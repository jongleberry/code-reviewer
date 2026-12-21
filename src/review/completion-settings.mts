import { COMPLETION_SUBAGENTS } from './rules/completion-parse.mts'
import type { RepoConfigs } from './rules/config.mts'
import { candidates, type MachineLayer } from './settings.mts'

export type CompletionSettings = {
  /** The most subagents one review starts to read what a cut-off pillar missed; 0 switches the pass off. */
  maxSubagents: number
  /** The machine layer that sets it; null when it is built-in. */
  from: MachineLayer
}

/**
 * The completion settings for `owner/name`: the value of the highest machine layer that sets it.
 * The reviewed repository's own file is never passed in: the pass spends the operator's money.
 */
export function resolveCompletion(configs: RepoConfigs, scope: string): CompletionSettings {
  for (const [layer, config] of candidates(configs, scope, undefined)) {
    const maxSubagents = config?.completion?.maxSubagents
    if (layer !== 'repository file' && maxSubagents !== undefined)
      return { maxSubagents, from: layer }
  }
  return { maxSubagents: COMPLETION_SUBAGENTS.default, from: null }
}
