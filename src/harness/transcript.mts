import { randomUUID } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync, readSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'

import type { Exec, ExecError } from '../review/benchmark/exec.mts'

export type Transcript = { file: string }

export async function modelOutput<T>(
  exec: Exec,
  label: string,
  binary: string,
  args: string[],
  options: Parameters<Exec>[2] & {
    /** Save the end of stderr beside the transcript in the run directory. */
    keepStderr?: boolean
  },
  read: (source: Transcript | string) => T,
): Promise<T> {
  let file: string | undefined
  let temporary = false
  function stdoutFile(runDir?: string) {
    temporary = runDir === undefined
    const dir = runDir === undefined ? tmpdir() : join(runDir, 'transcripts')
    if (!temporary) mkdirSync(dir, { recursive: true, mode: 0o700 })
    file = join(dir, `${label.replace(/[^a-z0-9_-]/giu, '-')}-${binary}-${randomUUID()}.jsonl`)
    return file
  }
  try {
    const { keepStderr, ...execOptions } = options
    const text = await exec(binary, args, {
      ...execOptions,
      stdoutFile,
      ...(keepStderr
        ? {
            // Called after stdoutFile, so it names the file beside that transcript.
            stderrFile: () =>
              temporary || file === undefined
                ? undefined
                : file.replace(/\.jsonl$/u, '.stderr.log'),
          }
        : {}),
      ...(options?.stallTimeoutMs === undefined ? {} : { stepLabel: label }),
    })
    return read(file === undefined ? text : { file })
  } finally {
    if (temporary && file) rmSync(file, { force: true })
  }
}

export function failedOutput(error: ExecError): Transcript | string {
  return error.transcript === undefined ? error.stdout : { file: error.transcript }
}

export function document(source: Transcript | string): string {
  return typeof source === 'string' ? source : readFileSync(source.file, 'utf8')
}

/** Decode one event at a time, including a final line without a newline. */
export function* lines(source: Transcript | string): Generator<string> {
  if (typeof source === 'string') {
    yield* source.split('\n')
    return
  }
  const buffer = Buffer.alloc(65536)
  const decoder = new StringDecoder()
  const fd = openSync(source.file, 'r')
  try {
    let pending = ''
    for (;;) {
      const size = readSync(fd, buffer)
      if (!size) break
      const parts = (pending + decoder.write(buffer.subarray(0, size))).split('\n')
      pending = parts.pop()!
      yield* parts
    }
    yield pending + decoder.end()
  } finally {
    closeSync(fd)
  }
}
