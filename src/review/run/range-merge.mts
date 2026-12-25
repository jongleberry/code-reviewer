import { SEVERITIES, type Finding } from '../finding.mts'
import { keepFallback } from './failed-steps.mts'
import type { DiffRange } from './diff-ranges.mts'
import { mergeRuns } from './runs-merge.mts'
import type { PillarResult } from './types.mts'

/** Names the range in every line that holds the review, so only that part needs covering. */
function named(run: PillarResult, { label }: DiffRange): PillarResult {
  const name = (lines: readonly string[]) => lines.map((line) => `${label}: ${line}`)
  return {
    ...run,
    ...(run.timedOut && { timedOut: name(run.timedOut) }),
    ...(run.noAnswer && { noAnswer: name(run.noAnswer) }),
    ...(run.cutInput && { cutInput: name(run.cutInput) }),
    ...(run.friction && {
      friction: run.friction.map((entry) =>
        entry.kind === 'too-large' ? { ...entry, what: `${label}: ${entry.what}` } : entry,
      ),
    }),
  }
}

/** One finding per place and title, the most severe of those the ranges raised. */
export function dedupeFindings(findings: readonly Finding[]): Finding[] {
  const kept = new Map<string, Finding>()
  for (const finding of findings) {
    const { path, line, side, title } = finding
    const key = JSON.stringify([path, line, side, title.trim().toLowerCase()])
    const earlier = kept.get(key)
    if (
      earlier === undefined ||
      SEVERITIES.indexOf(finding.severity) < SEVERITIES.indexOf(earlier.severity)
    ) {
      kept.set(key, finding)
    }
  }
  return [...kept.values()]
}

/** The runs of one pillar over the ranges, in range order, as the pillar's one result. */
export function mergeRanges(
  runs: readonly PillarResult[],
  ranges: readonly DiffRange[],
): PillarResult {
  const tagged = runs.map((run, at) => named(run, ranges[at] as DiffRange))
  const { friction, ...merged } = mergeRuns(tagged)
  // A range that fell back to another model is not lost behind one that did not.
  const ran = keepFallback(runs.find((run) => run.ran?.skipped?.[0]?.failure)?.ran, merged.ran)
  return {
    ...merged,
    findings: dedupeFindings(merged.findings),
    ...(friction?.length ? { friction } : {}),
    ...(ran === undefined ? {} : { ran }),
  }
}
