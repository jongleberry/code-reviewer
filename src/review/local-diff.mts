import type { RunTextCommand } from '../gh-cli/index.mts'
import { diffOr, twice } from './diff-unavailable.mts'
import type { PullTarget } from './target.mts'
import type { ChangedFile } from './triggers.mts'

/**
 * The diff of `headSha` against its merge base with `baseSha`, computed in a local checkout, which
 * is what GitHub shows for a pull request. Local git has no size limit, where GitHub refuses a
 * diff above 300 files. Both commits are fetched from origin by sha first, since a checkout of one
 * head need not have them.
 */
export async function localDiffBetween(
  git: RunTextCommand,
  tree: string,
  baseSha: string,
  headSha: string,
): Promise<string> {
  await git(['-C', tree, 'fetch', '--quiet', 'origin', baseSha, headSha])
  const mergeBase = (await git(['-C', tree, 'merge-base', baseSha, headSha])).trim()
  return git(['-C', tree, 'diff', '--no-color', '--no-ext-diff', mergeBase, headSha])
}

/**
 * The diff of `headSha` against `baseSha` from local git in `tree` when there is one, else from
 * `api`, which stands in when git cannot fetch or compare the commits twice running; that failure
 * is noted in `problems` and named in the error when `api` fails too.
 */
export async function localOrApiDiff(
  git: RunTextCommand,
  tree: string | undefined,
  [baseSha, headSha]: [string, string],
  api: () => Promise<string>,
  problems: Set<string>,
): Promise<string> {
  if (tree === undefined) return api()
  return diffOr(() => twice(() => localDiffBetween(git, tree, baseSha, headSha)), api, problems)
}

/**
 * The changed files of `headSha` against its merge base with `baseSha`, with their changed line
 * counts, from local git. A rename is marked `renamed` and counts its edited lines, a binary file
 * counts 0, as GitHub's file list does; unlike GitHub's, this list has no 3000-file cap.
 */
export async function localFilesBetween(
  git: RunTextCommand,
  tree: string,
  baseSha: string,
  headSha: string,
): Promise<ChangedFile[]> {
  await git(['-C', tree, 'fetch', '--quiet', 'origin', baseSha, headSha])
  const out = await git([
    '-C',
    tree,
    'diff',
    '--numstat',
    '-z',
    '-M',
    '--no-ext-diff',
    `${baseSha}...${headSha}`,
  ])
  return parseNumstat(out)
}

/** Parses `git diff --numstat -z -M`: `added TAB deleted TAB path NUL`, or `... TAB NUL old NUL new NUL` for a rename. */
export function parseNumstat(out: string): ChangedFile[] {
  const tokens = out.split('\0')
  const files: ChangedFile[] = []
  for (let i = 0; i < tokens.length; i++) {
    // Split at the first two tabs only: a path may itself contain a tab.
    const [added, deleted, ...rest] = (tokens[i] as string).split('\t')
    if (added === undefined || deleted === undefined || rest.length === 0) continue
    const path = rest.join('\t')
    // A binary file reports `-` for both counts; it has no changed lines.
    const lines = (Number(added) || 0) + (Number(deleted) || 0)
    if (path === '') {
      i += 2
      files.push({ path: tokens[i] as string, lines, renamed: true })
    } else {
      files.push({ path, lines })
    }
  }
  return files
}

/**
 * The commit to compare the head against. GitHub's `baseRefOid` goes stale when the base branch
 * moves and the pull request is rebased onto it: the merge base with the old tip then lists the
 * branch's own history as the pull request's. When the base branch's current tip, fetched from
 * origin by its full ref name so that a tag cannot stand in for it, descends from `baseRefOid`, it
 * is the base. Otherwise, or when git cannot fetch or compare, `baseRefOid` stands. When
 * `baseRefOid` is the tip, or the branch has not been merged into the head, both give the same
 * merge base. A pull request merged with a merge commit is the exception: the tip contains the
 * head, so `baseRefOid` stands (see `containsHead`).
 */
export async function effectiveBase(
  git: RunTextCommand,
  tree: string,
  pull: { baseRefName: string; baseRefOid: string; headRefOid: string },
): Promise<string> {
  const ref = `refs/remotes/origin/${pull.baseRefName}`
  try {
    await git([
      '-C',
      tree,
      'fetch',
      '--quiet',
      'origin',
      `+refs/heads/${pull.baseRefName}:${ref}`,
      pull.baseRefOid,
    ])
    const tip = (await git(['-C', tree, 'rev-parse', '--verify', `${ref}^{commit}`])).trim()
    // Exits 1 when the tip does not descend from `baseRefOid` (the branch was force-pushed).
    await git(['-C', tree, 'merge-base', '--is-ancestor', pull.baseRefOid, tip])
    return (await containsHead(git, tree, tip, pull.headRefOid)) ? pull.baseRefOid : tip
  } catch {
    return pull.baseRefOid
  }
}

/**
 * True when `tip` already holds the head's commits: the pull request was merged with a merge
 * commit (or fast-forwarded), so the merge base of the tip and the head is the head itself and the
 * range is empty. `baseRefOid` is then the base at merge time, which a merged pull request's range
 * needs. A squash or rebase merge leaves the head out of the tip's history, so the tip stays.
 */
async function containsHead(
  git: RunTextCommand,
  tree: string,
  tip: string,
  headSha: string,
): Promise<boolean> {
  try {
    await git(['-C', tree, 'merge-base', '--is-ancestor', headSha, tip])
    return true
  } catch {
    return false
  }
}

export type PullRange = { baseSha: string; headSha: string }

/** The pull request's head and base, read from GitHub; with a checkout, the effective base. */
export async function pullRange(
  target: PullTarget,
  run: RunTextCommand,
  git: RunTextCommand,
  tree: string | undefined,
): Promise<PullRange> {
  const view = await run([
    'pr',
    'view',
    String(target.pr),
    '-R',
    target.repo,
    '--json',
    'baseRefOid,baseRefName,headRefOid',
  ])
  const pull = JSON.parse(view) as { baseRefOid: string; baseRefName: string; headRefOid: string }
  const baseSha = tree === undefined ? pull.baseRefOid : await effectiveBase(git, tree, pull)
  return { baseSha, headSha: pull.headRefOid }
}

/**
 * The pull request's diff, changed files and base computed in a checkout, from one read of the
 * pull request per checkout. Each rejects when GitHub or git cannot answer; the caller falls back.
 */
export function pullReads(target: PullTarget, run: RunTextCommand, git: RunTextCommand) {
  // The diff and the file list come from one read, so they succeed or fail together: when either
  // falls back to GitHub's, both do, and neither names the local base.
  const reads = new Map<string, Promise<{ baseSha: string; diff: string; files: ChangedFile[] }>>()
  const both = (tree: string) => {
    const known = reads.get(tree)
    if (known !== undefined) return known
    const attempt = () =>
      pullRange(target, run, git, tree).then(async ({ baseSha, headSha }) => {
        // One after the other: both fetch the same commits, and two concurrent fetches in one
        // clone (beside other reviews' fetches) contend for its locks.
        const diff = await localDiffBetween(git, tree, baseSha, headSha)
        const files = await localFilesBetween(git, tree, baseSha, headSha)
        return { baseSha, diff, files }
      })
    // The first failure is often transient, so the read tries twice. Its outcome is kept either
    // way: the diff, the file list and the base all see the same attempt, and a failure sends all
    // three to GitHub together instead of letting a later retry mix local and GitHub reads.
    const read = twice(attempt)
    reads.set(tree, read)
    return read
  }
  return {
    diff: async (tree: string) => (await both(tree)).diff,
    files: async (tree: string) => (await both(tree)).files,
    /** The base the local diff and file list were computed against; rejects when they fell back. */
    base: async (tree: string) => (await both(tree)).baseSha,
  }
}
