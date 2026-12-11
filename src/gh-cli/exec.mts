import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { ghSpawnEnv } from './env.mts'
import { withRetry } from './retry.mts'

const execFileAsync = promisify(execFile)

/** Pull request diffs and paginated API output can exceed execFile's 1 MiB default. */
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024

/** A text-mode command runner: argv in, stdout out. Rejects on a non-zero exit. */
export type RunTextCommand = (args: string[]) => Promise<string>

/** The `child_process.execFile` shape `createCommandRunner` wraps — injectable for tests. */
export type ExecFileText = (
  command: string,
  args: string[],
  options?: { env: NodeJS.ProcessEnv; timeout?: number },
) => Promise<{ stdout: string }>

/**
 * Builds a `RunTextCommand` bound to a fixed binary. The default `exec` wraps `execFile` via
 * `promisify` so a test can inject a fake without spawning a real process; `runGh`/`runGit` below
 * are this factory applied to the two binaries this module cares about. `buildEnv` maps the
 * parent environment to the one the child is spawned with (identity by default).
 */
export function createCommandRunner(
  command: string,
  exec: ExecFileText = (cmd, args, options) =>
    execFileAsync(cmd, args, { ...options, encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES }),
  buildEnv: (env: NodeJS.ProcessEnv) => NodeJS.ProcessEnv = (env) => env,
  /** Kills the command after this many milliseconds; unbounded when absent. */
  timeoutMs?: number,
): RunTextCommand {
  return async (args) => {
    const env = buildEnv(process.env)
    const options = timeoutMs === undefined ? { env } : { env, timeout: timeoutMs }
    const { stdout } = await exec(command, args, options)
    return stdout
  }
}

/**
 * Runs `gh` and returns its stdout, with `CLICOLOR_FORCE` removed so `--json` output stays plain.
 * Transient failures of reads and idempotent writes are retried; see `withRetry`.
 */
export const runGh: RunTextCommand = withRetry(createCommandRunner('gh', undefined, ghSpawnEnv))

/** Runs `git` and returns its stdout. */
export const runGit: RunTextCommand = createCommandRunner('git')
