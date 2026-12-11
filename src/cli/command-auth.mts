import {
  AppNotInstalledError,
  isAppConfigFailure,
  RepositoryMovedError,
  splitRepo,
} from '../gh-cli/index.mts'
import type { ReviewDeps } from './deps.mts'
import { parseOwners } from './owners.mts'

/** Subcommands that call GitHub for a repository or owner; `run` checks the App in its own preflight. */
export const NEEDS_IDENTITY = new Set([
  'post',
  'status',
  'claim',
  'skip',
  'prepare',
  'review',
  'context',
])
export const NEEDS_APP = new Set([
  ...NEEDS_IDENTITY,
  'diff',
  'abort',
  'queue',
  'resolve',
  'settings',
  'outcomes',
])

/** The auth mode and trusted identity; with `--owner` or `--repo`, also whether the App covers it. */
export async function authCommand(
  values: { owner?: string | undefined; repo?: string[] | undefined },
  deps: ReviewDeps,
): Promise<unknown> {
  const identity = { mode: deps.authMode(), ...(await deps.authIdentity()) }
  const [repo] = values.repo ?? []
  const { owner, name } =
    repo === undefined ? { owner: values.owner, name: undefined } : splitRepo(repo)
  if (owner === undefined) return identity
  try {
    await deps.checkInstallation(owner, name)
    return identity
  } catch (error: unknown) {
    if (!(error instanceof AppNotInstalledError)) throw error
    return { ...identity, installationError: error.message }
  }
}

type Scope = { owner?: string | undefined; repo?: string[] | undefined }

/** Checks the App for `owner/name`, or once for where GitHub moved it when `follow` is set. */
async function checkFollowing(
  deps: ReviewDeps,
  owner: string,
  name: string | undefined,
  follow: boolean,
): Promise<void> {
  try {
    await deps.checkInstallation(owner, name)
  } catch (error: unknown) {
    if (!follow || !(error instanceof RepositoryMovedError)) throw error
    const moved = splitRepo(error.movedTo)
    await deps.checkInstallation(moved.owner, moved.name)
  }
}

/**
 * With the App configured, fails before any other work when it cannot act for the repositories or
 * owner in scope (and, when `identity`, cannot look up its own login): a configuration error, never
 * a fallback to the `gh` login. A transient GitHub failure is rethrown as it is. A no-op under the
 * `gh` login. With `followMoves`, a repository GitHub moved is checked under its new name instead:
 * `outcomes` keeps the recorded name for its tracker rows and reads GitHub under the new one.
 */
export async function requireApp(
  values: Scope,
  deps: ReviewDeps,
  identity: boolean,
  followMoves = false,
): Promise<void> {
  if (deps.authMode() !== 'app') return
  const scopes = new Map<string, [string, string | undefined]>()
  for (const repo of values.repo ?? []) {
    const { owner, name } = splitRepo(repo)
    scopes.set(`${owner}/${name}`, [owner, name])
  }
  for (const owner of parseOwners(values.owner)) scopes.set(owner, [owner, undefined])
  for (const [owner, name] of scopes.values()) {
    try {
      await checkFollowing(deps, owner, name, followMoves)
    } catch (error: unknown) {
      if (error instanceof AppNotInstalledError) throw error
      if (isAppConfigFailure(error)) {
        throw new Error(
          `The GitHub App is configured but cannot act for ${name === undefined ? owner : `${owner}/${name}`}, and the gh login is never used as a fallback: ${error.message}`,
          { cause: error },
        )
      }
      throw error
    }
  }
  if (identity && scopes.size > 0) {
    const { loginError } = await deps.authIdentity()
    if (loginError !== undefined) throw new Error(loginError)
  }
}
