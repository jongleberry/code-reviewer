import {
  spawn,
  type ChildProcessWithoutNullStreams,
  type SpawnOptionsWithoutStdio,
} from 'node:child_process'
import fs, { closeSync, openSync, writeFileSync } from 'node:fs'

/** The most stderr kept for the run directory: the end of it, where a hang or failure shows. */
export const STDERR_FILE_BYTES = 1024 * 1024

/** Backpressure pauses stdout alone. Stderr and the deadlines must keep running. */
export function streamExec(
  command: string,
  args: string[],
  options: SpawnOptionsWithoutStdio,
  file: string,
  tail: number,
  stderrFile?: string,
) {
  const { timeout, signal, ...settings } = options
  signal?.throwIfAborted()
  const fd = openSync(file, 'wx', 0o600)
  let child: ChildProcessWithoutNullStreams
  try {
    child = spawn(command, args, settings)
  } catch (error) {
    closeSync(fd)
    throw error
  }
  const output = fs.createWriteStream(file, { fd })
  let finish!: () => void
  const flushed = new Promise<void>((resolve) => {
    finish = resolve
  })
  let stdout = ''
  let stderr = ''
  let stderrKept = ''
  let failure: Error | undefined
  // A tool can inherit the pipes and outlive the CLI. Keep the deadline until close.
  const stop = () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    child.stdout.destroy()
    child.stderr.destroy()
    if (output.writableLength) {
      failure ??= Object.assign(new Error('Transcript write blocked'), {
        code: 'TRANSCRIPT_BLOCKED',
      })
      output.destroy()
      finish()
    }
  }
  const deadline = timeout ? setTimeout(stop, timeout) : undefined
  signal?.addEventListener('abort', stop, { once: true })
  output.once('error', (error) => {
    failure = error
    stop()
    finish()
  })
  output.once('close', finish)
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    stdout = (stdout + chunk).slice(-tail)
  })
  child.stdout.pipe(output, { end: false })
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-tail)
    if (stderrFile) stderrKept = (stderrKept + chunk).slice(-STDERR_FILE_BYTES)
  })
  const done = new Promise<{ stdout: string }>((resolve, reject) => {
    child.on('error', (error) => {
      failure = error
    })
    child.once('close', (code, exitSignal) => {
      output.end()
      // Evidence only: a failed write must not fail the step.
      if (stderrFile && stderrKept) {
        try {
          writeFileSync(stderrFile, stderrKept, { mode: 0o600 })
        } catch {
          // Ignored.
        }
      }
      void flushed.then(() => {
        if (failure || signal?.aborted || code !== 0) {
          reject(
            Object.assign(failure ?? new Error('Model process failed'), {
              code: failure && 'code' in failure ? failure.code : code,
              signal: exitSignal,
              killed: !failure && child.killed,
              transcript: file,
              stdout,
              stderr,
            }),
          )
        } else resolve({ stdout: '' })
      })
    })
  })
  return Object.assign(
    done.finally(() => {
      clearTimeout(deadline)
      signal?.removeEventListener('abort', stop)
    }),
    {
      child,
      stopBlockedWrite: () => {
        if (output.writableLength > 0) stop()
      },
    },
  )
}
