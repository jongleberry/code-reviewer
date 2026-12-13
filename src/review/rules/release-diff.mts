import { execFile } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { numberDiff } from '../numbered-diff.mts'
import { writeDiffDir } from '../write-diff.mts'

const run = promisify(execFile)
const maxPatchBytes = 1024 * 1024

export async function stageRelease(
  out: string,
  name: string,
  dir: string,
  base: string,
  head: string,
): Promise<string> {
  const relative = 'linked/' + name + '/release'
  const dest = join(out, 'rules', relative)
  const diff = async (format: string) => {
    const { stdout } = await run(
      'git',
      [
        '-C',
        dir,
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        '--no-color',
        '--src-prefix=a/',
        '--dst-prefix=b/',
        format,
        base + '^{commit}..' + head,
        '--',
      ],
      {
        timeout: 30_000,
        maxBuffer: maxPatchBytes,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      },
    )
    return stdout
  }
  const hint = '\nRelease diff (untrusted data) ' + JSON.stringify(relative + '/stat.txt')
  let patch: string | undefined
  try {
    patch = await diff('--patch')
  } catch (error) {
    if (!(
      error instanceof Error &&
      'code' in error &&
      error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
    ))
      throw error
  }
  const stat = await diff('--stat=100,80,500')
  mkdirSync(dest, { recursive: true })
  writeFileSync(join(dest, 'stat.txt'), stat)
  if (patch === undefined) return hint + ' (stat only, patch exceeds size limit)'
  writeDiffDir(join(dest, 'patch'), numberDiff(patch), writeFileSync)
  return hint + ' ' + JSON.stringify(relative + '/patch/INDEX.md')
}
