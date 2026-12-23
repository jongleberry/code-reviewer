import { CallTimeoutError } from '../gh-cli/call-timeout.mts'
import { ReviewError } from './finding.mts'

/**
 * The pull request's diff could not be read: the local checkout failed and so did GitHub. Names
 * both failures, so a person sees why the local read gave way, not only GitHub's refusal.
 */
export class DiffUnavailableError extends ReviewError {
  /** True when GitHub refused the diff for its size (above 300 files): retrying cannot help. */
  readonly tooLarge: boolean

  constructor(localReason: string, githubReason: string, tooLarge: boolean) {
    super(
      `${tooLarge ? 'The pull request is above the 300 files GitHub will diff, and the' : 'The'} local diff failed (${localReason}) and GitHub's diff failed (${githubReason}).`,
    )
    this.name = 'DiffUnavailableError'
    this.tooLarge = tooLarge
  }
}

function fullText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * One line naming why a command failed. A failed command's message is `Command failed: <argv>`
 * then its stderr, and the callers that print a reason keep one line, so this is the first line
 * that is not the `Command failed:` header.
 */
export function errorText(error: unknown): string {
  const lines = fullText(error)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
  return lines.find((line) => !line.startsWith('Command failed:')) ?? lines[0] ?? 'no reason given'
}

/**
 * Runs `read`, and once more when it fails: the first failure is often a transient git or lock
 * error. A call that ended at its time limit was already tried again by its runner.
 */
export async function twice<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (error) {
    if (error instanceof CallTimeoutError) throw error
    return read()
  }
}

/**
 * The local diff, else GitHub's. `local` makes its own retries (see `twice`). A local failure is
 * noted in `problems` once GitHub's diff has stood in for it, and, when GitHub's diff fails too,
 * named beside GitHub's in the error that is thrown.
 */
export async function diffOr(
  local: () => Promise<string>,
  api: () => Promise<string>,
  problems: Set<string>,
): Promise<string> {
  let localReason: string
  try {
    return await local()
  } catch (localError) {
    localReason = errorText(localError)
  }
  try {
    const patch = await api()
    problems.add(`the local diff failed twice, so GitHub's was used: ${localReason}`)
    return patch
  } catch (apiError) {
    throw new DiffUnavailableError(localReason, errorText(apiError), isTooLargeRefusal(apiError))
  }
}

/**
 * GitHub's refusal of a diff above 300 files is `HTTP 406 ... PullRequest.diff too_large`; the
 * `gh` CLI gives only that text, so it is matched here, once.
 */
export function isTooLargeRefusal(error: unknown): boolean {
  return /too_large|maximum number of files/i.test(fullText(error))
}
