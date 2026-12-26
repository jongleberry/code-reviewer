import type { RunTextCommand } from '../gh-cli/index.mts'

/** Local git in one checkout. */
export type TreeGit = (...args: string[]) => Promise<string>

export const treeGit =
  (git: RunTextCommand, tree: string): TreeGit =>
  (...args) =>
    git(['-C', tree, ...args])

const VERSION = /(\d+)\.(\d+)/u

/** The installed git is at least `major.minor`. */
async function gitAtLeast(git: TreeGit, major: number, minor: number): Promise<boolean> {
  const match = VERSION.exec(await git('--version'))
  if (match === null) return false
  const [have, haveMinor] = [Number(match[1]), Number(match[2])]
  return have > major || (have === major && haveMinor >= minor)
}

/** `git show --remerge-diff` needs git 2.36. */
export const supportsRemerge = (git: TreeGit) => gitAtLeast(git, 2, 36)

/** `git merge-tree --write-tree --merge-base` needs git 2.40. */
export const supportsMergeTreeBase = (git: TreeGit) => gitAtLeast(git, 2, 40)

/** `git --attr-source` needs git 2.41. */
export const supportsAttrSource = (git: TreeGit) => gitAtLeast(git, 2, 41)

/** The best common ancestor, or undefined when the commits share none. */
export async function mergeBase(git: TreeGit, a: string, b: string): Promise<string | undefined> {
  try {
    return (await git('merge-base', a, b)).trim() || undefined
  } catch {
    return undefined
  }
}

/** `ancestor` is reachable from `descendant`. */
export async function isAncestor(
  git: TreeGit,
  ancestor: string,
  descendant: string,
): Promise<boolean> {
  return (await mergeBase(git, ancestor, descendant)) === ancestor
}

export type Commit = { sha: string; parents: string[] }

/** The commits after `from` along the first-parent chain of `to`, newest first. */
export async function firstParentCommits(
  git: TreeGit,
  from: string,
  to: string,
): Promise<Commit[]> {
  const out = await git('rev-list', '--first-parent', '--parents', `${from}..${to}`)
  return out
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const [sha, ...parents] = line.trim().split(' ') as [string, ...string[]]
      return { sha, parents }
    })
}

const DRIVER_KEYS = '^merge\\..*\\.driver$'

/** The keys that configure a custom merge driver, from every config file git reads. */
async function mergeDriverKeys(git: TreeGit): Promise<string[]> {
  try {
    const out = await git('config', '-z', '--name-only', '--get-regexp', DRIVER_KEYS)
    return [...new Set(out.split('\0').filter((key) => key !== ''))]
  } catch (error) {
    // `git config` exits 1 when no key matches.
    if ((error as { code?: unknown }).code === 1) return []
    throw error
  }
}

/**
 * Git options that replace every configured merge driver with git's text merge for one command, so
 * a re-created merge is the same whether or not a driver's program is installed, and none of those
 * programs runs. `git merge-file` exits 255 for a binary file; that becomes a conflict that keeps
 * "ours", as the built-in text driver does.
 */
export async function textMergeDrivers(git: TreeGit): Promise<string[]> {
  const keys = await mergeDriverKeys(git)
  if (keys.length === 0) return []
  // The `ort` strategy merges with histogram; `merge-file` can be told to since git 2.44.
  const algorithm = (await gitAtLeast(git, 2, 44)) ? ' --diff-algorithm=histogram' : ''
  const driver = `git merge-file --quiet${algorithm} --marker-size=%L -L ours -L base -L theirs %A %O %B; s=$?; test $s -ne 255 || s=1; exit $s`
  return keys.flatMap((key) => {
    // `-c` ends the key at its first `=`, so such a driver would stay in place and run.
    if (key.includes('=')) throw new Error(`A merge driver name with "=" cannot be overridden.`)
    return ['-c', `${key}=${driver}`]
  })
}

/**
 * What each merge's author changed beyond git's own automatic merge, custom merge drivers replaced
 * by the text merge; empty for a clean merge.
 */
export async function remergeDiffs(git: TreeGit, shas: readonly string[]): Promise<string[]> {
  const drivers = await textMergeDrivers(git)
  return Promise.all(
    shas.map(async (sha) => {
      const out = await git(
        ...drivers,
        'show',
        '--remerge-diff',
        '--no-color',
        '--no-ext-diff',
        '--format=',
        sha,
      )
      return out.trim() === '' ? '' : out
    }),
  )
}

/** The plain diff between two commits, as a reviewer reads it. */
export const diffBetween = (git: TreeGit, from: string, to: string) =>
  git('diff', '--no-color', '--no-ext-diff', '--no-renames', from, to)

/**
 * The change `from..to` reduced to its file headers and its added and removed lines, so two diffs
 * of the same change against different bases compare equal: hunk positions and context lines drop
 * out, and binary content stays in.
 */
export async function changeSignature(git: TreeGit, from: string, to: string): Promise<string> {
  const diff = await git(
    'diff',
    '--no-color',
    '--no-ext-diff',
    '--no-renames',
    '--binary',
    '-U0',
    from,
    to,
  )
  return diff
    .split('\n')
    .filter((line) => !line.startsWith('index ') && !line.startsWith('@@'))
    .join('\n')
}

const PAIR = /^\s*\S+:\s+\S+\s+([=!<>])\s+\S+:\s+\S+/u

/**
 * `git range-diff` of the old commits against the new ones, or '' when every old commit pairs with
 * a new one (`=` identical, `!` differing in context or in how the change is split). Only an old
 * commit with no new one (`<`) or a new commit with no old one (`>`) shows a commit that was
 * squashed, dropped, split or added; the net change is compared separately.
 */
export async function nonTrivialRangeDiff(
  git: TreeGit,
  oldRange: string,
  newRange: string,
): Promise<string> {
  const out = await git('range-diff', '--no-color', oldRange, newRange)
  const pairs = out.split('\n').flatMap((line) => PAIR.exec(line)?.[1] ?? [])
  return pairs.every((mark) => mark === '=' || mark === '!') ? '' : out
}
