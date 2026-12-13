import { fileURLToPath } from 'node:url'

import { ExecError } from '../review/benchmark/exec.mts'
import { SWEEP_TOKEN_ENV } from '../outcomes/lock.mts'
import { classifyFailure, isAppConfigFailure, splitRepo } from '../gh-cli/index.mts'
import { assertOwner, reviewSettings } from '../review/index.mts'
import { resolveTrustedAuthors } from '../review/trust.mts'
import { RUN_EXIT, type RunExit } from '../run/output.mts'
import { Precondition } from '../run/preflight.mts'
import { createHarness } from '../wait/harness.mts'
import { wait, waitFailure, type WaitRun } from '../wait/wait.mts'
import type { RepliesLine } from './command-replies-line.mts'
import type { ReviewDeps } from './deps.mts'
import { parseOwners } from './owners.mts'

export type WaitValues = {
  owner?: string | undefined
  timeout?: string | undefined
  'cursor-name'?: string | undefined
  'ignore-sender'?: string[] | undefined
  label?: string[] | undefined
}

/** Agents reply to CodeRabbit's threads under the same login authors use; its events never need the reviewer. */
export const DEFAULT_IGNORE_SENDERS = ['coderabbitai[bot]']
const DEFAULT_TIMEOUT_SECONDS = 2 * 60 * 60
const DEFAULT_CURSOR_NAME = 'review-loop'
/** Start each command from the checkout so a running wait picks up pulls. */
const CLI_ENTRY = fileURLToPath(new URL('../../bin/code-reviewer.mts', import.meta.url))

/** `2h`, `30m`, `90s` or a bare number of seconds. */
export function parseTimeout(text: string | undefined): number {
  if (text === undefined) return DEFAULT_TIMEOUT_SECONDS
  const match = /^(\d+)([smh])?$/u.exec(text)
  const seconds = match === null ? 0 : Number(match[1]) * { s: 1, m: 60, h: 3600 }[match[2] ?? 's']!
  if (seconds <= 0) throw new Precondition('--timeout must be a duration such as 2h, 30m or 90s.')
  return seconds
}

/** The real GitHub reads, child commands, and hook-harness's in-process client. */
export function createWaitRun(deps: ReviewDeps): WaitRun {
  const run = (repo: string) => {
    const { owner, name } = splitRepo(repo)
    return deps.runner(owner, name)
  }
  return {
    harness: createHarness(),
    isOpen: async ({ repo, pr }) =>
      (await run(repo)(['api', `repos/${repo}/pulls/${pr}`, '--jq', '.state'])).trim() === 'open',
    isReviewable: async ({ repo, pr }) =>
      (
        await run(repo)(['api', `repos/${repo}/pulls/${pr}`, '--jq', '.state == "open" or .merged'])
      ).trim() === 'true',
    commentAuthor: async (repo, id) => {
      try {
        const login = (
          await run(repo)(['api', `repos/${repo}/pulls/comments/${id}`, '--jq', '.user.login'])
        ).trim()
        return login === '' ? undefined : login
      } catch (error) {
        // A comment deleted before it was read is gone; any other failure is still the caller's.
        if (classifyFailure(error).reason === 'HTTP 404') return undefined
        throw error
      }
    },
    replies: async ({ repo, pr }) => {
      let stdout
      try {
        const args = [CLI_ENTRY, 'replies', '--repo', repo, '--pr', String(pr), '--post', 'auto']
        stdout = await deps.exec(process.execPath, args)
      } catch (error) {
        // Held, noop and error results also carry a complete JSON line.
        if (!(error instanceof ExecError) || !error.stdout.trim()) throw error
        let result: RepliesLine
        try {
          result = JSON.parse(error.stdout) as RepliesLine
        } catch (parseError) {
          // Keep the child's signal and stderr when it died partway through the line.
          if (parseError instanceof SyntaxError) {
            parseError.cause = error.cause
            error.cause = parseError
          }
          throw error
        }
        if (result.exitCode !== error.code) throw error
        return result
      }
      return JSON.parse(stdout) as RepliesLine
    },
    // The sweep reads GitHub and writes only the state directory, so it needs no setting: clones come
    // from CODE_REVIEWER_CLONE_ROOT when set, else the compare API answers.
    // `outcomes` runs as a child process the sweep's deadline kills (a gh or git call in flight may finish
    // by itself). It exits 0 when it skipped pull requests it could not read, so its summary says.
    sweep: {
      owner: async (owner, signal, token) => {
        const summary = await deps.exec(
          process.execPath,
          [CLI_ENTRY, 'outcomes', '--owner', owner],
          { signal, env: { [SWEEP_TOKEN_ENV]: token } },
        )
        const {
          unread = [],
          behind = 0,
          warnings = [],
        } = JSON.parse(summary) as { unread?: string[]; behind?: number; warnings?: string[] }
        // Pull requests it could not read fail the owner; the other warnings are reported all the same.
        const failure =
          unread.length > 0
            ? `${unread.length} pull request(s) could not be read: ${unread.slice(0, 3).join('; ')}`
            : undefined
        return { complete: behind === 0, warnings, ...(failure === undefined ? {} : { failure }) }
      },
      digest: async () => {
        await deps.exec(process.execPath, [CLI_ENTRY, 'outcomes', 'digest'])
      },
    },
  }
}

/**
 * `code-reviewer wait`: hook-harness is polled for request labels and review-comment replies, filtered
 * in code (docs/wait.md). Prints one JSON line when something needs the session and exits 0, or
 * 11 at the timeout, 12 for a configuration problem and 13 for a hook-harness outage.
 */
export async function runWaitCommand(
  values: WaitValues,
  deps: ReviewDeps,
  run: WaitRun = createWaitRun(deps),
): Promise<RunExit> {
  let result
  try {
    const owners = parseOwners(values.owner)
    if (owners.length === 0)
      throw new Precondition('wait needs --owner (a login, or a comma list).')
    for (const owner of owners) {
      try {
        assertOwner(owner)
      } catch (error) {
        throw new Precondition((error as Error).message, { cause: error })
      }
      try {
        if (deps.authMode() === 'app') await deps.checkInstallation(owner)
      } catch (error) {
        if (isAppConfigFailure(error)) {
          throw new Precondition((error as Error).message, { cause: error })
        }
        throw error
      }
    }
    const own = new Set<string>()
    for (const owner of owners) {
      const identity = async () => (await deps.authIdentity()).login
      for (const login of await resolveTrustedAuthors(
        deps.runner(owner),
        identity,
        deps.authMode() === 'gh',
      ))
        own.add(login)
    }
    if (own.size === 0) throw new Precondition('the reviewer identity is unknown.')
    const requested = new Set(values.label ?? [])
    for (const owner of owners)
      requested.add(reviewSettings(deps.configs(), owner).labels.requested)
    const ignoreSenders = values['ignore-sender'] ?? DEFAULT_IGNORE_SENDERS
    result = await wait(
      {
        owners,
        labels: [...requested],
        ignoreSenders: [...own, ...ignoreSenders],
        timeoutSeconds: parseTimeout(values.timeout),
        cursorName: values['cursor-name'] ?? DEFAULT_CURSOR_NAME,
        own,
      },
      deps,
      run,
    )
  } catch (error) {
    const failure = waitFailure(error)
    process.stdout.write(
      `${JSON.stringify({ outcome: 'error', exitCode: failure.exitCode, error: failure.error })}\n`,
    )
    return failure.exitCode
  }
  process.stdout.write(`${JSON.stringify(result)}\n`)
  return result.exitCode
}

/** A bad flag or subcommand argument: wait's own JSON error line and the configuration exit code. */
export function waitUsageFailure(reason: string): RunExit {
  process.stdout.write(
    `${JSON.stringify({ outcome: 'error', exitCode: RUN_EXIT.precondition, error: reason })}\n`,
  )
  return RUN_EXIT.precondition
}
