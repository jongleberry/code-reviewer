import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { stallSummary } from '../../harness/stall-summary.mts'
import { streamExec } from './stream-exec.mts'
import { watchStall } from './stall.mts'

/** Runs a binary and resolves stdout; rejects on a non-zero exit. */
export type Exec = (
  command: string,
  args: string[],
  /** `env` is added to this process's environment for the child only. */
  options?: {
    stepLabel?: string
    stdoutFile?: (runDir?: string) => string
    runDir?: string
    cwd?: string
    /** Require a successful probe with this binary before sending it the prompt. */
    checkArgs?: string[]
    stdin?: string
    stdinBytes?: Buffer
    timeoutMs?: number
    /** Kills the child, as `timeoutMs` does, when it writes nothing to stdout or stderr for this long. */
    stallTimeoutMs?: number
    /** When false, stderr output does not count as activity for `stallTimeoutMs`. Defaults to true. */
    stderrResetsStall?: boolean
    /** Kills the child as a stall when `completed`, fed each stdout line in order, accepts the last one and nothing follows for `ms`. */
    stallAfterCompleted?: { ms: number; completed: (line: string) => boolean }
    /** Where to save the end of the child's stderr (at most 1 MiB), or nothing for the run directory-less case. */
    stderrFile?: (runDir?: string) => string | undefined
    isFinal?: (line: string) => boolean
    onKillAfterResult?: () => void
    env?: Record<string, string>
    /** Kills the child and rejects when aborted. */
    signal?: AbortSignal
  },
) => Promise<string>

export function inRun(exec: Exec, runDir: string): Exec {
  return (command, args, options) =>
    exec(command, args, options?.stdoutFile ? { ...options, runDir } : options)
}

const execFileAsync = promisify(execFile)

const TAIL = 600

function tail(text: string): string {
  return text.trim().slice(-TAIL)
}

/** A non-zero exit, keeping the exit code and stdout for callers that expect one (`git diff`). */
export class ExecError extends Error {
  readonly code: unknown
  readonly stdout: string
  transcript?: string

  constructor(message: string, code: unknown, stdout: string, cause: unknown) {
    super(message, { cause })
    this.code = code
    this.stdout = stdout
  }
}

/** The inactivity watchdog killed the child before the overall deadline. */
export class StallError extends ExecError {}

/** Runs a binary; a failure reports the exit code and output tails, never the (long) arguments. */
export const defaultExec: Exec = async (command, args, options = {}) => {
  if (options.checkArgs) {
    const { checkArgs, stdoutFile: _file, stdin: _stdin, stdinBytes: _bytes, ...probe } = options
    await defaultExec(command, checkArgs, {
      ...probe,
      timeoutMs: Math.min(10000, options.timeoutMs ?? 10000),
    })
  }
  const file = options.stdoutFile?.(options.runDir)
  let watcher: ReturnType<typeof watchStall> | undefined
  try {
    const settings = {
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(options.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
      ...(options.env === undefined ? {} : { env: { ...process.env, ...options.env } }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    }
    const stderrFile = file ? options.stderrFile?.(options.runDir) : undefined
    const running = file
      ? streamExec(command, args, settings, file, TAIL, stderrFile)
      : execFileAsync(command, args, {
          ...settings,
          encoding: 'utf8',
          maxBuffer: 256 * 1024 * 1024,
        })
    let inputError: Error | undefined
    running.child.stdin
      ?.on('error', (error) => {
        inputError = error
      })
      .end(options.stdinBytes ?? options.stdin)
    if (
      options.stallTimeoutMs !== undefined ||
      options.isFinal !== undefined ||
      options.stallAfterCompleted !== undefined
    ) {
      watcher = watchStall(
        running.child,
        options.stallTimeoutMs,
        options.isFinal,
        'stopBlockedWrite' in running ? running.stopBlockedWrite : undefined,
        options.stderrResetsStall,
        options.stallAfterCompleted,
      )
    }
    const { stdout } = await running
    if (inputError) throw new ExecError(`${command} failed to read stdin`, null, stdout, inputError)
    if (watcher?.state === 'terminating') options.onKillAfterResult?.()
    return stdout
  } catch (error) {
    if (error instanceof ExecError) throw error
    // execFile errors carry the captured output as strings (empty when the binary never ran).
    const failure = error as {
      transcript?: string
      code?: unknown
      stdout: string
      stderr: string
      signal?: string
      killed?: boolean
    }
    // execFile's deadline can send SIGTERM first. A CLI with a signal handler
    // may report a numeric exit code instead of the signal that caused it.
    if (
      (watcher?.state === 'answered' || watcher?.state === 'terminating') &&
      failure.killed &&
      !options.signal?.aborted &&
      (failure.signal === 'SIGKILL' ||
        failure.signal === 'SIGTERM' ||
        typeof failure.code === 'number')
    ) {
      options.onKillAfterResult?.()
      return file ? '' : failure.stdout
    }
    const blocked = failure.code === 'TRANSCRIPT_BLOCKED'
    const stalled = !blocked && watcher?.state === 'stalled'
    const label = stalled && options.stepLabel ? options.stepLabel + ': ' : ''
    const parts = [
      stalled
        ? `${label}${command} stalled: no output for ${String((watcher?.stalledMs as number) / 1000)} seconds${watcher?.afterCompleted ? ' after a completed command' : ''}`
        : `${command} exited with ${String(failure.code)}`,
      blocked
        ? 'Transcript write blocked'
        : stalled && file
          ? stallSummary(file)
          : tail(failure.stdout ?? ''),
      tail(failure.stderr ?? ''),
    ]
    const message = parts.filter((part) => part.length > 0).join('\n')
    const Failure = stalled ? StallError : ExecError
    const problem = new Failure(message, failure.code, failure.stdout ?? '', error)
    if (failure.transcript && options.runDir) problem.transcript = failure.transcript
    throw problem
  } finally {
    watcher?.stop()
  }
}
