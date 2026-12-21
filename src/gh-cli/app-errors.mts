export class AppAuthError extends Error {
  readonly status: number | undefined
  constructor(message: string, status?: number, options?: ErrorOptions) {
    super(message, options)
    this.name = 'AppAuthError'
    this.status = status
  }
}

/**
 * The App is configured but not installed for `owner` (or does not cover `repo`). A machine uses
 * the App or the `gh` login, never a mix, so this is an error and not a fallback.
 */
export class AppNotInstalledError extends AppAuthError {
  readonly owner: string
  readonly repo: string | undefined
  constructor(owner: string, repo: string | undefined, cause: unknown) {
    const where = repo === undefined ? owner : `${owner}/${repo}`
    super(
      `The GitHub App is configured but not installed for ${where}. Install it for ${
        repo === undefined ? 'that owner' : 'that repository'
      }, or review ${where} from a machine with no App configured; the gh login is never used as a fallback.`,
      404,
    )
    this.name = 'AppNotInstalledError'
    this.owner = owner
    this.repo = repo
    this.cause = cause
  }
}

/**
 * The App has no installation for `owner/repo` because GitHub moved that repository to `movedTo`:
 * the name is out of date, and installing the App on the old owner would not help. Still a
 * not-installed error, so no caller falls back to the `gh` login.
 */
export class RepositoryMovedError extends AppNotInstalledError {
  readonly movedTo: string
  constructor(owner: string, repo: string, movedTo: string, cause: unknown) {
    super(owner, repo, cause)
    this.name = 'RepositoryMovedError'
    this.movedTo = movedTo
    this.message = `${owner}/${repo} was moved to ${movedTo}; use the new name (a record made before the move, such as a review tracker row, still has the old one). The gh login is never used as a fallback.`
  }
}

/**
 * Whether an App failure is a configuration problem (bad key, token refused, not installed): any
 * `AppAuthError` except a GitHub 5xx or 429. Those and a network error are transient (retried
 * before they surface), not configuration.
 */
export function isAppConfigFailure(error: unknown): error is AppAuthError {
  return error instanceof AppAuthError && !isTransientAppStatus(error.status)
}

function isTransientAppStatus(status: number | undefined): boolean {
  return status !== undefined && (status === 429 || status >= 500)
}

/** A failure that outlasted its retries but is GitHub's or the network's, not the config's. */
export function isTransientAppFailure(error: unknown): boolean {
  return error instanceof AppAuthError
    ? isTransientAppStatus(error.status)
    : error instanceof TypeError
}
