import type { RunTextCommand } from '../gh-cli/index.mts'
import { compareRange } from './changed-file.mts'
import { localOrApiCompare } from './local-compare.mts'
import { localOrApiDiff } from './local-diff.mts'
import type { SinceReads } from './since-read.mts'

export function comparisonReads(
  repo: string,
  run: RunTextCommand,
  git: RunTextCommand,
  problems: Set<string>,
): Pick<SinceReads, 'compare' | 'compareDiff'> {
  const compareUrl = (base: string, head: string) => `repos/${repo}/compare/${base}...${head}`
  return {
    compare: (base, head, generatedPaths, tree) =>
      localOrApiCompare(
        tree === undefined ? undefined : { git, tree, problems },
        { base, head },
        () => compareRange(run, compareUrl(base, head), generatedPaths),
        generatedPaths,
      ),
    compareDiff: (base, head, tree) =>
      localOrApiDiff(
        git,
        tree,
        [base, head],
        () => run(['api', compareUrl(base, head), '-H', 'Accept: application/vnd.github.diff']),
        problems,
      ),
  }
}
