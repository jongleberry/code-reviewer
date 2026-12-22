import type { TreeGit } from './push-git.mts'

export type RangeCommit = { sha: string; subject: string }

const lines = (out: string) => out.split('\n').filter((line) => line !== '')
const nul = (out: string) => out.split('\0').filter((name) => name !== '')

export async function hasCommit(git: TreeGit, ref: string): Promise<boolean> {
  try {
    await git('cat-file', '-e', `${ref}^{commit}`)
    return true
  } catch {
    return false
  }
}

/** The non-merge commits of `from..to`, oldest first; at most `max` of the newest. */
export async function rangeCommits(
  git: TreeGit,
  from: string,
  to: string,
  max: number,
): Promise<RangeCommit[]> {
  const out = await git(
    'log',
    '--no-merges',
    '--reverse',
    '--format=%H%x09%s',
    `--max-count=${max}`,
    `${from}..${to}`,
  )
  return lines(out).map((line) => {
    const [sha, ...subject] = line.split('\t') as [string, ...string[]]
    return { sha, subject: subject.join('\t') }
  })
}

/** Commits of `limit..head` that `upstream` holds an equivalent patch for (`git cherry`). */
export async function patchEquivalent(
  git: TreeGit,
  upstream: string,
  head: string,
  limit: string,
): Promise<Set<string>> {
  const out = await git('cherry', upstream, head, limit)
  return new Set(
    lines(out).flatMap((line) => (line.startsWith('- ') ? [line.slice(2).trim()] : [])),
  )
}

/** Commits of `limit..head` that `upstream` does not contain; the rest are its ancestors. */
export async function notInUpstream(
  git: TreeGit,
  upstream: string,
  head: string,
  limit: string,
): Promise<Set<string>> {
  return new Set(lines(await git('rev-list', '--no-merges', head, `^${limit}`, `^${upstream}`)))
}

/**
 * Git options that make a merge ignore tracked and global gitattributes: a merge driver such as
 * `union` can drop an edit and still report success. The clone's own `info/attributes` still
 * applies; no pull request can write it. Needs `supportsAttrSource`; an older git rejects them.
 */
async function ignoringAttributes(git: TreeGit): Promise<string[]> {
  const noAttributes = (await git('hash-object', '-t', 'tree', '/dev/null')).trim()
  return ['-c', 'core.attributesFile=/dev/null', `--attr-source=${noAttributes}`]
}

/**
 * Merging what `tip` changes against `from` into the default branch changes nothing: the change is
 * already there, whatever commit landed it (a squash merge included), even when other lines of the
 * same files were edited since. A conflict proves nothing: the default branch edited the same lines
 * since, or edited a file that `tip` adds. Needs `supportsAttrSource`.
 */
export async function contentOnDefault(
  git: TreeGit,
  defaultRef: string,
  from: string,
  tip: string,
): Promise<boolean> {
  if ((await git('diff', '--name-only', from, tip)) === '') return false
  // Both reads use one commit: another process may move the ref in a shared clone.
  const landed = (await git('rev-parse', defaultRef)).trim()
  const current = (await git('rev-parse', `${landed}^{tree}`)).trim()
  try {
    const merged = await git(
      ...(await ignoringAttributes(git)),
      'merge-tree',
      '--write-tree',
      `--merge-base=${from}`,
      landed,
      tip,
    )
    return lines(merged)[0] === current
  } catch {
    return false
  }
}

/** The files each commit of `from..to` changes, by commit, as raw paths (not git's quoted spelling). */
export async function filesByCommit(
  git: TreeGit,
  from: string,
  to: string,
): Promise<Map<string, string[]>> {
  const out = await git(
    'log',
    '-z',
    '--no-merges',
    '--no-renames',
    '--name-only',
    '--format=%x01%H',
    `${from}..${to}`,
  )
  const byCommit = new Map<string, string[]>()
  let files: string[] = []
  for (const token of nul(out)) {
    // git ends a commit's header with a newline that `-z` leaves in front of the next token.
    const name = token.replace(/^\n/u, '')
    if (name.startsWith('\u0001')) {
      files = []
      byCommit.set(name.slice(1).trim(), files)
    } else files.push(name)
  }
  return byCommit
}

/** `git merge-tree` exits 1 for a merge with conflicts and still prints its answer. */
function conflictedMerge(error: unknown): string {
  const { code, stdout } = error as { code?: unknown; stdout?: string }
  if (code === 1 && stdout !== undefined) return stdout
  throw error
}

/**
 * What a merge commit of `parents` is compared with: git's automatic merge of them, and the files
 * git could not merge. Git cannot replay an octopus merge, so that one is compared with each parent.
 */
async function automaticMerge(git: TreeGit, parents: string[]) {
  if (parents.length > 2) return { trees: parents, conflicted: [] }
  const [tree, ...conflicted] = nul(
    await git(
      ...(await ignoringAttributes(git)),
      'merge-tree',
      '--write-tree',
      '--name-only',
      '--no-messages',
      '-z',
      ...parents,
    ).catch(conflictedMerge),
  ) as [string, ...string[]]
  return { trees: [tree], conflicted }
}

/**
 * The files where a merge commit of `from..to` is not git's own clean merge, as raw paths: a person
 * edited, resolved a conflict, or dropped one side's change. Keeping one side of a binary or a
 * modify/delete conflict matches what git left in its tree, so conflicted files count by name.
 */
export async function mergeEditedFiles(git: TreeGit, from: string, to: string): Promise<string[]> {
  const merges = lines(await git('rev-list', '--merges', '--parents', `${from}..${to}`))
  const files = new Set<string>()
  for (const line of merges) {
    const [sha, ...parents] = line.split(' ') as [string, ...string[]]
    const { trees, conflicted } = await automaticMerge(git, parents)
    for (const file of conflicted) files.add(file)
    for (const tree of trees) {
      const changed = nul(await git('diff', '-z', '--no-renames', '--name-only', tree, sha))
      for (const file of changed) files.add(file)
    }
  }
  return [...files]
}

/** The default branch's name from `origin/HEAD`, or undefined when the clone does not know it. */
export async function defaultBranchName(git: TreeGit): Promise<string | undefined> {
  try {
    const ref = (await git('symbolic-ref', '--short', 'refs/remotes/origin/HEAD')).trim()
    return ref.replace(/^origin\//u, '') || undefined
  } catch {
    return undefined
  }
}

/** Whether `origin` has the branch: a failed lookup is unknown, an empty answer is proof. */
export async function remoteBranch(
  git: TreeGit,
  ref: string,
): Promise<'present' | 'missing' | 'unknown'> {
  try {
    const out = await git('ls-remote', '--heads', 'origin', `refs/heads/${ref}`)
    return out.trim() === '' ? 'missing' : 'present'
  } catch {
    return 'unknown'
  }
}
