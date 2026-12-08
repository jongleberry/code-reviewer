import {
  EFFORTS,
  readCheck,
  reportCheckRun,
  repoSettings,
  type CheckRunResult,
  type CheckRunStep,
  type CheckState,
  type Effort,
  type LabelNames,
  type PullTarget,
} from '../review/index.mts'
import { splitRepo } from '../gh-cli/index.mts'
import { requirePillars, type PillarSettings } from '../review/pillars-settings.mts'
import { resolvePlanValues, type PlanValues } from '../review/plan-settings.mts'
import { requireValidConfig } from './config-check.mts'
import type { ReviewDeps } from './deps.mts'

export async function labelsFor(deps: ReviewDeps, repo: string): Promise<LabelNames> {
  return (await repoSettings(deps, repo)).labels
}

/** Parses `--effort`; undefined when not given. */
export function effort(value: string | undefined): Effort | undefined {
  if (value === undefined) return undefined
  const found = EFFORTS.find((candidate) => candidate === value)
  if (found === undefined) throw new Error(`--effort must be one of ${EFFORTS.join(', ')}.`)
  return found
}

/** What `prepare` reads from the config: the pillars and the plan values, from one read of the repository's file. */
export async function prepareSettingsFor(
  deps: ReviewDeps,
  repo: string,
): Promise<{ pillars: PillarSettings; values: PlanValues }> {
  const own = (await requireValidConfig(deps, repo)).config
  return {
    pillars: requirePillars(deps.configs(), repo, own),
    values: resolvePlanValues(deps.configs(), repo, own),
  }
}

/**
 * Writes the check run `step` for the pull request's repository, on `headSha` when the caller
 * already holds the head it reviewed; otherwise on the head read once now. A failure is returned
 * as `{ status: 'failed' }`; the caller owns passing it on.
 */
export async function checkRunFor(
  deps: ReviewDeps,
  target: PullTarget,
  step: CheckRunStep,
  headSha?: string,
): Promise<CheckRunResult> {
  const { owner, name } = splitRepo(target.repo)
  return await reportCheckRun({
    settings: await repoSettings(deps, target.repo),
    mode: deps.authMode(),
    run: deps.runner(owner, name),
    repo: target.repo,
    appLogin: async () => (await deps.authIdentity()).login,
    trusted: () => deps.createIo(target).trustedAuthors(),
    headSha: () =>
      headSha === undefined ? deps.createIo(target).headSha() : Promise.resolve(headSha),
    step,
  })
}

/** What this reviewer's check says at `headSha`; an error of the lookup is `unreadable`, never "none". */
export async function checkStateFor(
  deps: ReviewDeps,
  target: PullTarget,
  headSha: string,
): Promise<CheckState> {
  const { owner, name } = splitRepo(target.repo)
  return readCheck({
    mode: deps.authMode(),
    run: deps.runner(owner, name),
    repo: target.repo,
    name: (await repoSettings(deps, target.repo)).checkRun.name,
    headSha,
    appLogin: async () => (await deps.authIdentity()).login,
    trusted: () => deps.createIo(target).trustedAuthors(),
  })
}
