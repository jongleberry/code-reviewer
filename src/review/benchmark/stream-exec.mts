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
  const fd = openSync(file, 'wx', 0o600)
  let child: ChildProcessWithoutNullStreams
  try {
    child = spawn(command, args, options)
  } catch (error) {
    closeSync(fd)
    throw error
  }
  let stdout = ''
  let stderr = ''
  let failure: Error | undefined
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    stdout = (stdout + chunk).slice(-tail)
    try {
      fs.writeFileSync(fd, chunk)
    } catch (error) {
      failure = error as Error
      child.kill('SIGKILL')
    }
  })
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-tail)
  })
  const done = new Promise<{ stdout: string }>((resolve, reject) => {
    child.on('error', (error) => {
      failure = error
    })
    child.once('close', (code, signal) => {
      if (failure || code !== 0) {
        reject(
          Object.assign(failure ?? new Error('Model process failed'), {
            code: failure && 'code' in failure ? failure.code : code,
            signal,
            killed: !failure && child.killed,
            transcript: file,
            stdout,
            stderr,
          }),
        )
      } else resolve({ stdout: '' })
    })
  })
  return Object.assign(
    done.finally(() => closeSync(fd)),
    { child },
  )
}
