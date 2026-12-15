import type { RepoConfig, RepoConfigs } from './rules/config.mts'
import type { LearningsConfig } from './rules/learnings-parse.mts'
import { DEFAULT_RUN, type RunSettings } from './rules/run-parse.mts'
import type { TargetConfig } from './rules/target-config.mts'
import type { CheckRunSettings, LabelNames } from './rules/settings-parse.mts'

export type { CheckRunSettings, LabelNames } from './rules/settings-parse.mts'

/** The label names a repository gets when neither its file nor its owner's file sets them. */
export const DEFAULT_LABELS: LabelNames = {
  /** Added by a requester (human or agent) to ask the standing reviewer for a review. */
  requested: 'final-review:requested',
  /** Set while a review runs, so a restart can find reviews it abandoned. */
  processing: 'final-review:in-progress',
  /** Set while a finished review waits for a person; no machine claims it until it is posted, skipped or aborted. */
  held: 'final-review:held',
}

/** The check a repository gets when no file names one; it is always written. */
export const DEFAULT_CHECK_RUN: CheckRunSettings = { name: 'Final Code Review' }

export type ReviewSettings = {
  labels: LabelNames
  checkRun: CheckRunSettings
}

/** Where a setting's value came from. */
export type SettingLayer = 'machine repo' | 'machine owner' | 'repository file' | 'default'

export type SettingLayers = {
  labels: Record<keyof LabelNames, SettingLayer>
  checkRun: SettingLayer
}

export type Candidate = readonly [Exclude<SettingLayer, 'default'>, RepoConfig | undefined]

/** Highest layer first: machine repo file, machine owner file, then the repository's own file. */
export function candidates(
  configs: RepoConfigs,
  scope: string,
  target: RepoConfig | undefined,
): Candidate[] {
  const [owner = '', name] = scope.toLowerCase().split('/')
  return [
    ['machine repo', name === undefined ? undefined : configs.byRepo.get(`${owner}/${name}`)],
    ['machine owner', configs.byOwner.get(owner)],
    ['repository file', name === undefined ? undefined : target],
  ]
}

/**
 * Resolves settings for `owner/name`, or for `owner` alone, per key: the machine repo file, the
 * machine owner file, the repository's own file, then the defaults. Labels merge by name.
 */
export function reviewSettings(
  configs: RepoConfigs,
  scope: string,
  target?: RepoConfig,
): ReviewSettings {
  const layers = candidates(configs, scope, target)
  const labels = { ...DEFAULT_LABELS }
  for (const [, config] of layers.toReversed()) Object.assign(labels, config?.labels)
  return {
    labels,
    checkRun:
      layers.find(([, config]) => config?.checkRun !== undefined)?.[1]?.checkRun ??
      DEFAULT_CHECK_RUN,
  }
}

/** The layer each setting of `reviewSettings` came from. */
export function settingLayers(
  configs: RepoConfigs,
  scope: string,
  target?: RepoConfig,
): SettingLayers {
  const layers = candidates(configs, scope, target)
  const labelLayer = (key: keyof LabelNames): SettingLayer =>
    layers.find(([, config]) => config?.labels?.[key] !== undefined)?.[0] ?? 'default'
  return {
    labels: {
      requested: labelLayer('requested'),
      processing: labelLayer('processing'),
      held: labelLayer('held'),
    },
    checkRun: layers.find(([, config]) => config?.checkRun !== undefined)?.[0] ?? 'default',
  }
}

export type MachineLayer = 'machine repo' | 'machine owner' | null

/**
 * One machine-only key: the highest machine layer that sets it. The reviewed repository's own file
 * is never consulted.
 */
export function machineSetting<K extends keyof RepoConfig>(
  configs: RepoConfigs,
  scope: string,
  key: K,
): { value: RepoConfig[K] | undefined; from: MachineLayer } {
  const [layer, config] = candidates(configs, scope, undefined).find(
    ([, candidate]) => candidate?.[key] !== undefined,
  ) ?? [null, undefined]
  return {
    value: config?.[key],
    from: layer === 'machine repo' || layer === 'machine owner' ? layer : null,
  }
}

/** Whether the verifier may answer other reviewers' open threads: off unless a machine layer enables it. */
export function resolveAnswers(
  configs: RepoConfigs,
  scope: string,
): { enabled: boolean; from: MachineLayer } {
  const { value, from } = machineSetting(configs, scope, 'answers')
  return { enabled: value?.enabled ?? false, from }
}

/** The learnings service a review reads from: none unless a machine layer configures one. */
export function resolveLearnings(
  configs: RepoConfigs,
  scope: string,
): { value: LearningsConfig | undefined; from: MachineLayer } {
  return machineSetting(configs, scope, 'learnings')
}

/** Whether `run` turns the requester's explicit check list into focus points: off unless a machine layer enables it. */
export function resolveRequestFocus(
  configs: RepoConfigs,
  scope: string,
): { enabled: boolean; from: MachineLayer } {
  const { value, from } = machineSetting(configs, scope, 'requestFocus')
  return { enabled: value?.enabled ?? false, from }
}

/**
 * The `run` settings for `owner/name`: the highest machine layer that sets the key, over the
 * defaults. Only removed-setting notices come from the repository file.
 */
export function resolveRun(configs: RepoConfigs, scope: string, target?: RepoConfig): RunSettings {
  const run = candidates(configs, scope, undefined).find(
    ([, candidate]) => candidate?.run !== undefined,
  )?.[1]?.run
  return {
    rules: { ...DEFAULT_RUN.rules, ...run?.rules },
    removed: [
      ...(run?.removed ?? []),
      ...candidates(configs, scope, target).flatMap(([, config]) => config?.removed ?? []),
    ],
  }
}

/** What `repoSettings` reads: the machine configs and, per repository, its own file. */
export type SettingsSource = {
  configs(): RepoConfigs
  targetConfig(repo: string): Promise<TargetConfig>
}

/** `reviewSettings` for one repository, including the file it keeps on its default branch. */
export async function repoSettings(source: SettingsSource, repo: string): Promise<ReviewSettings> {
  return reviewSettings(source.configs(), repo, (await source.targetConfig(repo)).config)
}

/** Problems found in the files that feed `owner`'s settings, for `settings` to print. */
export function settingsProblems(configs: RepoConfigs, owner: string): string[] {
  const prefix = owner.toLowerCase()
  return configs.problems.filter((problem) => {
    const lower = problem.toLowerCase()
    return lower.startsWith(`${prefix}.`) || lower.startsWith(`${prefix}/`)
  })
}
