import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import {
  CallTimeoutError,
  callName,
  GH_TIMEOUT_MS,
  gitTimeoutMs,
  recordStall,
} from './call-timeout.mts'
import { ghSpawnEnv } from './env.mts'
import { withRetry, withTimeoutRetry } from './retry.mts'

const execFileAsync = promisify(execFile)

/** Pull request diffs and paginated API output can exceed execFile's 1 MiB default. */
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024

/** A text-mode command runner: argv in, stdout out. Rejects on a non-zero exit. */
export type RunTextCommand = (args: string[], signal?: AbortSignal) => Promise<string>

/** The `child_process.execFile` shape `createCommandRunner` wraps — injectable for tests. */
export type ExecFileText = (
  command: string,
  args: string[],
  options?: {
    env: NodeJS.ProcessEnv
    timeout?: number
    signal?: AbortSignal
  },
) => Promise<{ stdout: string }>

/** `execFile` sets `killed` when it stopped the child itself, which it does at the timeout. */
const wasKilled = (error: unknown) =>
  error instanceof Error && 'killed' in error && error.killed === true

/**
 * Builds a `RunTextCommand` bound to a fixed binary. The default `exec` wraps `execFile` via
 * `promisify` so a test can inject a fake without spawning a real process; `runGh`/`runGit` below
 * are this factory applied to the two binaries this module cares about. `buildEnv` maps the
 * parent environment to the one the child is spawned with (identity by default).
 */
export function createCommandRunner(
  command: string,
  exec: ExecFileText = async (cmd, args, { signal, ...options } = { env: process.env }) => {
    const pending = execFileAsync(cmd, args, {
      ...options,
      encoding: 'utf8',
      maxBuffer: MAX_OUTPUT_BYTES,
    })
    // execFile's killSignal applies to its timeout, but abort sends SIGTERM.
    const kill = () => pending.child.kill('SIGKILL')
    signal?.addEventListener('abort', kill, { once: true })
    try {
      return await pending
    } finally {
      signal?.removeEventListener('abort', kill)
    }
  },
  buildEnv: (env: NodeJS.ProcessEnv) => NodeJS.ProcessEnv = (env) => env,
  /**
   * Stops the command after this many milliseconds with a `CallTimeoutError`; unbounded when
   * absent. A function picks the limit from the arguments.
   */
  limit?: number | ((args: readonly string[]) => number | undefined),
): RunTextCommand {
  return async (args, signal) => {
    signal?.throwIfAborted()
    const env = buildEnv(process.env)
    const timeoutMs = typeof limit === 'function' ? limit(args) : limit
    const options = timeoutMs === undefined ? { env } : { env, timeout: timeoutMs }
    const started = performance.now()
    try {
      const { stdout } = await exec(command, args, signal ? { ...options, signal } : options)
      return stdout
    } catch (error) {
      if (timeoutMs === undefined || signal?.aborted || !wasKilled(error)) throw error
      const elapsed = performance.now() - started
      const timeout = new CallTimeoutError(callName(command, args), elapsed, error)
      recordStall(timeout)
      throw timeout
    }
  }
}

/**
 * Runs `gh` and returns its stdout, with `CLICOLOR_FORCE` removed so `--json` output stays plain.
 * Transient failures of reads and idempotent writes are retried; see `withRetry`.
 */
export const runGh: RunTextCommand = withRetry(
  createCommandRunner('gh', undefined, ghSpawnEnv, GH_TIMEOUT_MS),
)

/** Runs `git` and returns its stdout. A call that uses the network has a limit and one retry at it. */
export const runGit: RunTextCommand = withTimeoutRetry(
  createCommandRunner('git', undefined, undefined, gitTimeoutMs),
)
