import { execFile } from 'node:child_process'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'

import { watchStall } from './stall.mts'

/** Runs a binary and resolves stdout; rejects on a non-zero exit. */
export type Exec = (
  command: string,
  args: string[],
  /** `env` is added to this process's environment for the child only. */
  options?: {
    cwd?: string
    timeoutMs?: number
    /** Kills the child, as `timeoutMs` does, when it writes nothing to stdout or stderr for this long. */
    stallTimeoutMs?: number
    isFinal?: (line: string) => boolean
    onKillAfterResult?: () => void
    env?: Record<string, string>
    /** Kills the child and rejects when aborted. */
    signal?: AbortSignal
  },
) => Promise<string>

const execFileAsync = promisify(execFile)

const TAIL = 600

function tail(text: string): string {
  return text.trim().slice(-TAIL)
}

/** A non-zero exit, keeping the exit code and stdout for callers that expect one (`git diff`). */
export class ExecError extends Error {
  readonly code: unknown
  readonly stdout: string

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
  const { isFinal } = options
  let grace: NodeJS.Timeout | undefined
  let stalled = false
  let stopWatching = () => {}
  try {
    const running = execFileAsync(command, args, {
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(options.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
      ...(options.env === undefined ? {} : { env: { ...process.env, ...options.env } }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    })
    // No caller feeds a child input, and one that reads it (`codex exec`) waits while the pipe is open.
    running.child.stdin?.end()
    if (options.stallTimeoutMs !== undefined) {
      stopWatching = watchStall(running.child, options.stallTimeoutMs, () => {
        stalled = true
      })
    }
    if (isFinal !== undefined) {
      const child = running.child
      const lines = createInterface({ input: child.stdout! })
      const check = (line: string) => {
        if (stalled || !isFinal(line)) return
        lines.off('line', check)
        stopWatching()
        // Allow normal CLI teardown, but bound it even if cleanup keeps writing.
        grace = setTimeout(() => {
          child.kill('SIGKILL')
          // A descendant may still hold the other end of either pipe open.
          child.stdout!.destroy()
          child.stderr!.destroy()
        }, 2_000)
      }
      lines.on('line', check)
    }
    const { stdout } = await running
    return stdout
  } catch (error) {
    // execFile errors carry the captured output as strings (empty when the binary never ran).
    const failure = error as {
      code?: unknown
      stdout: string
      stderr: string
      signal?: string
      killed?: boolean
    }
    // execFile's own deadline can send SIGTERM before the grace timer fires.
    if (
      grace !== undefined &&
      failure.killed &&
      !options.signal?.aborted &&
      (failure.signal === 'SIGKILL' || failure.signal === 'SIGTERM')
    ) {
      options.onKillAfterResult?.()
      return failure.stdout
    }
    const parts = [
      stalled
        ? `${command} stalled: no output for ${String((options.stallTimeoutMs as number) / 1000)} seconds`
        : `${command} exited with ${String(failure.code)}`,
      tail(failure.stdout),
      tail(failure.stderr),
    ]
    const message = parts.filter((part) => part.length > 0).join('\n')
    const Failure = stalled ? StallError : ExecError
    throw new Failure(message, failure.code, failure.stdout, error)
  } finally {
    clearTimeout(grace)
    stopWatching()
  }
}
