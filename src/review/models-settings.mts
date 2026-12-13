import type { EvidenceSource } from './rules/evidence-parse.mts'
import { evidenceCapabilities } from './run/pillar-capabilities.mts'
import { stepProblems } from './step-check.mts'
import { candidatesFor, resolveModelPlan, type Candidate, type ModelPlan } from './models.mts'
import { resolveEvidence } from './grant-settings.mts'
import type { RepoConfig, RepoConfigs } from './rules/config.mts'
import { machineSetting, type MachineLayer } from './settings.mts'

export type ModelSettings = {
  plan: ModelPlan
  /** The machine layer whose `models` applies; null when none sets one, which leaves the defaults. */
  from: MachineLayer
}

/**
 * The models for `owner/name` (or `owner`): the highest machine layer that sets `models`, over the
 * defaults, then the `--model` overrides. The reviewed repository's own file is never consulted.
 */
export function resolveModels(
  configs: RepoConfigs,
  scope: string,
  overrides: Record<string, Candidate[]> = {},
): ModelSettings {
  const { value, from } = machineSetting(configs, scope, 'models')
  return { plan: resolveModelPlan(value, overrides), from }
}

/** Only the effective review settings include trusted evidence sources and CLI overrides together. */
export function evidenceModelProblems(
  { plan, from }: ModelSettings,
  sources: readonly EvidenceSource[],
  repo: string,
  overrides: Record<string, Candidate[]> = {},
): string[] {
  const credentialed = sources.find(({ env }) => Object.keys(env).length > 0)
  if (!credentialed) return []
  const commands = sources.flatMap(({ commands }) => commands)
  const list = candidatesFor(plan, ['evidence'], 'medium')
  const [problem] = stepProblems(
    'evidence',
    list,
    '',
    evidenceCapabilities(commands, credentialed.env),
  )
  if (problem) {
    const scope = from === 'machine owner' ? repo.split('/')[0] : repo
    const where = overrides.evidence ? '--model evidence' : `${scope}.json models`
    return [`${where}: evidence with env requires enforced command prefixes. ${problem}`]
  }
  return []
}

export function requireReviewModels(
  configs: RepoConfigs,
  repo: string,
  target: RepoConfig | undefined,
  overrides: Record<string, Candidate[]>,
) {
  const { sources } = resolveEvidence(configs, repo, target)
  const models = resolveModels(configs, repo, overrides)
  const [problem] = evidenceModelProblems(models, sources, repo, overrides)
  if (problem) throw new Error(problem)
  return { models, sources }
}
