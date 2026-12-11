import type { RunTextCommand } from '../gh-cli/index.mts'
import { changedFile } from './changed-file.mts'
import { errorText } from './diff-unavailable.mts'
import type { SinceDiff } from './since-diff.mts'
import { reviewableLines, sourceLines } from './triggers.mts'

/** One file of `git diff --numstat -z -M`, in the compare API's shape. */
type NumstatFile = { filename: string; status?: string; additions: number; deletions: number }

const count = (text: string) => (text === '-' ? 0 : Number(text))

/**
 * The files of `git diff --numstat -z -M`: `A\tD\tpath\0`, or for a rename `A\tD\t\0old\0new\0`.
 * A binary file counts `-` lines, read as 0, as the compare API counts it.
 */
function parseNumstat(out: string): NumstatFile[] {
  const parts = out.split('\0')
  const files: NumstatFile[] = []
  for (let at = 0; at < parts.length; at += 1) {
    const match = /^(\d+|-)\t(\d+|-)\t(.*)$/su.exec(parts[at] as string)
    if (match === null) continue
    const lines = { additions: count(match[1] as string), deletions: count(match[2] as string) }
    if (match[3] !== '') {
      files.push({ filename: match[3] as string, ...lines })
      continue
    }
    files.push({ filename: parts[at + 2] as string, status: 'renamed', ...lines })
    at += 2
  }
  return files
}

/**
 * What the compare API says of `base...head`, from the clone at `tree`: the status from the merge
 * base, and the files and lines of the three-dot diff, which is the range the API lists. Undefined
 * when either commit is not in the clone (a base force-pushed away, a head not fetched): only
 * GitHub can say whether it still has it. A clone has no file cap, so the result is never truncated.
 */
async function localCompare(
  git: RunTextCommand,
  tree: string,
  range: { base: string; head: string },
  generatedPaths?: readonly string[],
): Promise<SinceDiff | undefined> {
  const { base, head } = range
  const present = await Promise.all(
    [base, head].map((sha) =>
      git(['-C', tree, 'cat-file', '-e', `${sha}^{commit}`]).then(
        () => true,
        () => false,
      ),
    ),
  )
  if (present.includes(false)) {
    // A commit the clone lacks is normal (a base force-pushed away); a clone git cannot read throws.
    await git(['-C', tree, 'rev-parse', '--git-dir'])
    return undefined
  }
  const mergeBase = (await git(['-C', tree, 'merge-base', base, head])).trim()
  const status =
    base === head
      ? 'identical'
      : mergeBase === base
        ? 'ahead'
        : mergeBase === head
          ? 'behind'
          : 'diverged'
  const files = parseNumstat(
    await git(['-C', tree, 'diff', '--numstat', '-z', '-M', `${base}...${head}`]),
  ).map(changedFile)
  return {
    status,
    paths: files.map((file) => file.path),
    lines: reviewableLines(files, generatedPaths),
    sourceLines: sourceLines(files, generatedPaths),
  }
}

/**
 * The clone's compare when it has both commits, else `api`'s. A clone that fails is noted in
 * `problems`, so a broken clone shows; a commit it lacks is not a failure.
 */
export async function localOrApiCompare(
  local: { git: RunTextCommand; tree: string; problems: Set<string> } | undefined,
  range: { base: string; head: string },
  api: () => Promise<SinceDiff>,
  generatedPaths?: readonly string[],
): Promise<SinceDiff> {
  if (local !== undefined) {
    try {
      const found = await localCompare(local.git, local.tree, range, generatedPaths)
      if (found !== undefined) return found
    } catch (error) {
      local.problems.add(`the local compare failed, so GitHub's was used: ${errorText(error)}`)
    }
  }
  return api()
}
