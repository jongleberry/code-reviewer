import { pluginRoot } from '../plugin-root.mts'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  mkdtempDisposableSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { GREP_BYTES, GREP_TOO_LARGE } from './git-grep.mts'
import { gitReads } from './git-read.mts'
import type { HarnessRun } from './types.mts'

export function checkoutMetadata(cwd: string) {
  const file = join(cwd, '.git')
  if (!existsSync(file)) return undefined
  if (lstatSync(file).isSymbolicLink()) throw new Error('Refusing symlinked Git metadata')
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trimEnd()
  const [dir, common] = git(
    'rev-parse',
    '--path-format=absolute',
    '--absolute-git-dir',
    '--git-common-dir',
  ).split('\n') as [string, string]
  if (dir === common) {
    if (dir === join(realpathSync(cwd), '.git')) {
      return { dir, common }
    }
    // A separate Git directory or submodule stores its backlink in the module's own config.
    const worktree = git('config', '--local', '--get', 'core.worktree')
    if (resolve(dir, worktree) === realpathSync(cwd)) return { dir, common }
  } else {
    const backlink = join(dir, 'gitdir')
    if (
      lstatSync(backlink, { throwIfNoEntry: false })?.isFile() &&
      resolve(dir, readFileSync(backlink, 'utf8').trimEnd()) === realpathSync(file)
    ) {
      return { dir, common }
    }
  }
  throw new Error('Git metadata does not point back to this checkout')
}

/**
 * Git skips empty and `#` lines in `alternates`, so a file with only those borrows nothing.
 * Sandboxes can leave an empty placeholder there.
 */
function borrowsObjects(common: string) {
  const file = join(common, 'objects/info/alternates')
  if (!existsSync(file)) return false
  return readFileSync(file, 'utf8')
    .split('\n')
    .some((line) => line !== '' && !line.startsWith('#'))
}

/** Only the parent selects the checkout. A command cannot choose a different cwd or Git binary. */
export function gitStep(request: HarnessRun) {
  if (!request.can.files || !request.cwd) return undefined
  const metadata = checkoutMetadata(request.cwd)
  if (!metadata) return undefined
  if (borrowsObjects(metadata.common))
    throw new Error('Git reads require a self-contained object store')
  const dir = mkdtempDisposableSync(join(tmpdir(), 'review-git-'))
  try {
    const executable = join(dir.path, 'read.mjs')
    if (!/^\/[a-zA-Z0-9_./-]+$/u.test(executable)) throw new Error('Unsafe Git launcher path')
    writeFileSync(
      join(dir.path, 'checkout'),
      JSON.stringify({ cwd: realpathSync(request.cwd), gitDir: metadata.dir, home: homedir() }),
    )
    for (const file of ['git-read.mts', 'git-grep.mts'])
      copyFileSync(join(pluginRoot(), 'src/harness/' + file), join(dir.path, file))
    const entry = readFileSync(join(pluginRoot(), 'src/harness/git-entry.mjs'), 'utf8')
    writeFileSync(executable, '#!' + process.execPath + '\n' + entry, {
      mode: 0o500,
    })
    const note =
      'For Git reads use only ' +
      executable +
      ' <command> [options] [HEAD, origin/HEAD or hex revisions] [-- paths]. Commands: ' +
      gitReads.join(', ') +
      '. Compare two revisions for diff. The wrapper reads a command, then its options, revisions and `--` paths, and refuses anything else. For grep, options such as -n -i -E -w -F -e and -A/-B/-C <n> are allowed; exclude paths with ":!path" after --. show and cat-file also take revision:path. A path is the exact name of a file or directory, never a pattern, so brackets and other characters need no escaping beyond shell quoting; it is relative to the checkout, does not start with "-" or ":", and has no ".", ".." or ".git" part and no control characters. ' +
      `A grep that would print over ${GREP_BYTES} bytes prints match counts per file instead and exits ${GREP_TOO_LARGE}: search again, narrowed by paths or a more specific pattern.`
    // What the wrapper must read beside itself and the checkout, for a harness that sandboxes it.
    const reads = [...new Set([process.execPath, metadata.dir, metadata.common])]
    return { executable, note, reads, [Symbol.dispose]: () => dir.remove() }
  } catch (error) {
    dir.remove()
    throw error
  }
}

export type GitStep = ReturnType<typeof gitStep>
