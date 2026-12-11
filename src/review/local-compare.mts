import type { RunTextCommand } from '../gh-cli/index.mts'
import { errorText } from './diff-unavailable.mts'
import { parseNumstat } from './local-diff.mts'
import type { SinceDiff } from './since-diff.mts'
import { reviewableLines, sourceLines } from './triggers.mts'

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
    await git(['-C', tree, 'diff', '--numstat', '-z', '-M', '--no-ext-diff', `${base}...${head}`]),
  )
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
