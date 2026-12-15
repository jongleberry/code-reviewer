import {
  spawn,
  type ChildProcessWithoutNullStreams,
  type SpawnOptionsWithoutStdio,
} from 'node:child_process'
import fs, { closeSync, openSync } from 'node:fs'

/** Write each chunk before taking another. The stall detector sees the same live pipes. */
export function streamExec(
  command: string,
  args: string[],
  options: SpawnOptionsWithoutStdio,
  file: string,
  tail: number,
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
  // A tool can inherit the pipes and outlive the CLI. Keep the deadline until close.
  let stopped = false
  const stop = () => {
    stopped = true
    child.kill('SIGKILL')
    child.stdout.destroy()
    child.stderr.destroy()
  }
  const deadline = timeout ? setTimeout(stop, timeout) : undefined
  signal?.addEventListener('abort', stop, { once: true })
  let stdout = ''
  let stderr = ''
  let failure: Error | undefined
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    stdout = (stdout + chunk).slice(-tail)
    try {
      fs.writeFileSync(fd, chunk)
    } catch (error) {
      failure = error as Error
      stop()
    }
  })
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-tail)
  })
  const done = new Promise<{ stdout: string }>((resolve, reject) => {
    child.on('error', (error) => {
      failure = error
    })
    child.once('close', (code, exitSignal) => {
      if (failure || stopped || code !== 0) {
        reject(
          Object.assign(failure ?? new Error('Model process failed'), {
            code: failure && 'code' in failure ? failure.code : code,
            signal: stopped ? 'SIGKILL' : exitSignal,
            killed: !failure && (stopped || child.killed),
            transcript: file,
            stdout,
            stderr,
          }),
        )
      } else resolve({ stdout: '' })
    })
  })
  return Object.assign(
    done.finally(() => {
      clearTimeout(deadline)
      signal?.removeEventListener('abort', stop)
      closeSync(fd)
    }),
    { child },
  )
}
