import type { RunTextCommand } from '../gh-cli/index.mts'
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
 * merge base.
 */
export async function effectiveBase(
  git: RunTextCommand,
  tree: string,
  pull: { baseRefName: string; baseRefOid: string },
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
    return tip
  } catch {
    return pull.baseRefOid
  }
}

export type PullRange = { baseSha: string; headSha: string }

/** The pull request's head and effective base, read from GitHub and `tree`. */
export async function localPullRange(
  target: PullTarget,
  run: RunTextCommand,
  git: RunTextCommand,
  tree: string,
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
  return { baseSha: await effectiveBase(git, tree, pull), headSha: pull.headRefOid }
}

/**
 * The pull request's diff, changed files and base computed in a checkout, from one read of the
 * pull request per checkout. Each rejects when GitHub or git cannot answer; the caller falls back.
 */
export function pullReads(target: PullTarget, run: RunTextCommand, git: RunTextCommand) {
  const ranges = new Map<string, Promise<PullRange>>()
  const rangeIn = (tree: string) => {
    const known = ranges.get(tree)
    if (known !== undefined) return known
    const read = localPullRange(target, run, git, tree)
    ranges.set(tree, read)
    return read
  }
  const diffs = new Map<string, Promise<string>>()
  const lists = new Map<string, Promise<ChangedFile[]>>()
  const diff = (tree: string) => {
    const known = diffs.get(tree)
    if (known !== undefined) return known
    const read = rangeIn(tree).then(({ baseSha, headSha }) =>
      localDiffBetween(git, tree, baseSha, headSha),
    )
    diffs.set(tree, read)
    return read
  }
  const files = (tree: string) => {
    const known = lists.get(tree)
    if (known !== undefined) return known
    const read = rangeIn(tree).then(({ baseSha, headSha }) =>
      localFilesBetween(git, tree, baseSha, headSha),
    )
    lists.set(tree, read)
    return read
  }
  return {
    diff,
    files,
    /**
     * The base only when the diff and the file list were both computed against it here: when
     * either falls back to GitHub's, which describes `baseRefOid`, this rejects too.
     */
    async base(tree: string) {
      await Promise.all([diff(tree), files(tree)])
      return (await rangeIn(tree)).baseSha
    },
  }
}
