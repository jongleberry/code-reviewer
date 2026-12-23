import { GH_TIMEOUT_MS, gitTimeoutMs } from '../gh-cli/call-timeout.mts'
import { createCommandRunner, type ExecFileText, type RunTextCommand } from '../gh-cli/exec.mts'
import { withRetry, withTimeoutRetry } from '../gh-cli/retry.mts'
import type { Exec } from './benchmark/exec.mts'

/** `Exec` wraps the error of `execFile`, whose `killed` says the time limit stopped the child. */
function throughExec(exec: Exec): ExecFileText {
  return async (command, args, { timeout } = { env: process.env }) => {
    try {
      const options = timeout === undefined ? undefined : { timeoutMs: timeout }
      return { stdout: await exec(command, args, options) }
    } catch (error) {
      const { cause } = error as Error
      throw cause instanceof Error && 'killed' in cause && cause.killed === true ? cause : error
    }
  }
}

/** `runGit` over an `Exec`: the same limits, retry and stall report. */
export const limitedGit = (
  exec: Exec,
  limit: (args: readonly string[]) => number | undefined = gitTimeoutMs,
): RunTextCommand =>
  withTimeoutRetry(createCommandRunner('git', throughExec(exec), undefined, limit))

/** `runGh` over an `Exec`: the same limit, retries and stall report. */
export const limitedGh = (exec: Exec): RunTextCommand =>
  withRetry(createCommandRunner('gh', throughExec(exec), undefined, GH_TIMEOUT_MS))
