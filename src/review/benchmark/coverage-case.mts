import { join } from 'node:path'

import { diffFileName, splitDiff } from '../diff-files.mts'
import { ReviewError } from '../finding.mts'
import { splitForCoverage, type ReviewedFile } from '../run/coverage-files.mts'
import { unquoteGitPath } from '../sql-scan.mts'
import { COVERAGE_PILLAR, FILES_PER_SUBAGENT } from '../coverage.mts'
import { COVERAGE_SUBAGENTS } from '../rules/coverage-parse.mts'
import { coveragePillarText } from '../run/coverage-step.mts'
import { joinedCommands, type PillarOutput } from '../run/pillar-output.mts'
import type { EvalCase, ExpectedFinding } from './cases.mts'
import type { BenchDeps } from './cli.mts'
import { COMPARISON_PILLAR } from './pillar-applies.mts'
import { CONTEXT_DIR } from './snapshot-context.mts'
import { describeStepFailure, StepFailure } from '../../harness/runner.mts'
import { addUsage, type Usage } from './usage.mts'

/** The unopened changed paths a case hands the coverage step; `bench --pillar coverage` runs the cases that declare it. */
export type CoverageFields = { coverageFiles?: string[] }

/** The harness record of a failure that names none, such as an error thrown before a harness ran. */
const NOT_RAN = { harness: 'none', model: 'none', waitedMs: 0 }

/** The most files a case may hand the step: what the live step splits among its largest subagent count. */
const MAX_COVERAGE_FILES = COVERAGE_SUBAGENTS.max * FILES_PER_SUBAGENT

/** Parses a case's optional `coverageFiles`: a non-empty list of distinct changed paths. */
export function parseCoverageFiles(value: unknown, where: string): string[] | undefined {
  if (value === undefined) return undefined
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some((path) => typeof path !== 'string' || path.length === 0) ||
    value.length > MAX_COVERAGE_FILES ||
    new Set(value).size !== value.length
  )
    throw new ReviewError(
      `${where}: coverageFiles must be a non-empty list of at most ${MAX_COVERAGE_FILES} distinct file paths`,
    )
  return value as string[]
}

/**
 * The files a case hands the coverage step, in the shape the live step builds them: the path, its
 * changed lines, and the patch the snapshot wrote for it. A path the diff does not change stops
 * the run before any model call.
 */
export function coverageFilesFor(item: EvalCase, diff: string): ReviewedFile[] {
  const changed = splitDiff(diff).map((file, index) => ({
    path: unquoteGitPath(file.path),
    lines: file.added + file.removed,
    patch: join(CONTEXT_DIR, 'diff', diffFileName(index)),
  }))
  return (item.coverageFiles ?? []).map((path) => {
    const file = changed.find((entry) => entry.path === path)
    if (file === undefined)
      throw new ReviewError(
        `${item.id}: coverageFiles names ${path}, which the diff does not change`,
      )
    return file
  })
}

/**
 * The files split into the groups the live step runs, one subagent each: the live `splitForCoverage`,
 * so a list of at most `FILES_PER_SUBAGENT` files stays one group in list order.
 */
export const coverageGroups = (files: readonly ReviewedFile[]): ReviewedFile[][] =>
  splitForCoverage(files, COVERAGE_SUBAGENTS.max).groups

/**
 * Runs the coverage call for each group, the way the live step runs a subagent per group, and
 * merges the answers into the case's one result: findings in group order, the union of skills,
 * reads and searches, cost and turns summed. The groups run one after another, as `--jobs` counts a
 * case as one run, and a group that fails fails the case at once.
 */
export async function runCoverageGroups<Output extends PillarOutput>(
  prompt: string,
  groups: readonly (readonly ReviewedFile[])[],
  run: (pillarPrompt: string) => Promise<Output>,
): Promise<PillarOutput | Output> {
  // One group is one call whose answer is kept whole, as before a list could be split.
  if (groups.length === 1)
    return run(coveragePillarText(prompt, groups[0] as readonly ReviewedFile[]))
  // One after another, so a case holds one `--jobs` slot and runs one model call at a time.
  const outputs: Output[] = []
  for (const group of groups) {
    try {
      outputs.push(await run(coveragePillarText(prompt, group)))
    } catch (error) {
      // The failed case still cost what its finished groups did; their findings are not published.
      const failure = describeStepFailure(error)
      const spent = outputs.reduce<Usage | null>(
        (total, output) => addUsage(total, output.usage),
        failure.usage,
      )
      throw new StepFailure(failure.message, spent, failure.ran ?? NOT_RAN, error)
    }
  }
  const union = (key: 'skills' | 'reads' | 'searches') => [
    ...new Set(outputs.flatMap((output) => output[key])),
  ]
  return {
    findings: outputs.flatMap((output) => output.findings),
    friction: outputs.flatMap((output) => output.friction),
    skills: union('skills'),
    reads: union('reads'),
    searches: union('searches'),
    ...joinedCommands(outputs),
    usage: outputs.reduce<PillarOutput['usage'] | null>(
      (total, output) => addUsage(total, output.usage),
      null,
    ) as PillarOutput['usage'],
  }
}

/** The `coverageFiles` of a case, required by a case that expects a coverage finding; a mined case may declare them. */
export function parseCoverageCase(
  raw: Record<string, unknown>,
  expected: readonly ExpectedFinding[],
  where: string,
): CoverageFields {
  const coverageFiles = parseCoverageFiles(raw.coverageFiles, `${where} (case ${String(raw.id)})`)
  if (coverageFiles === undefined && expected.some((entry) => entry.pillar === COVERAGE_PILLAR))
    throw new ReviewError(
      `${where}: a case expecting a coverage finding must declare coverageFiles`,
    )
  if (coverageFiles !== undefined && expected.some((entry) => entry.pillar === COMPARISON_PILLAR))
    throw new ReviewError(
      `${where}: case ${String(raw.id)} declares coverageFiles, so it cannot expect a ${COMPARISON_PILLAR} finding; the ${COMPARISON_PILLAR} run is its comparison arm, graded on the coverage expectation`,
    )
  return coverageFiles === undefined ? {} : { coverageFiles }
}

/** The patch the step was told to read for each file it was handed, so a patch read can count as opening the file. */
export const patchesOf = (files: readonly ReviewedFile[]): Record<string, string> =>
  Object.fromEntries(files.map((file) => [file.path, file.patch]))

/** The coverage step runs on the cases that declare `coverageFiles`: none is a usage error, the rest are named. */
export function noteCoverageCases(
  cases: readonly EvalCase[],
  loadsOnly: boolean,
  deps: Pick<BenchDeps, 'log'>,
): void {
  if (loadsOnly) throw new Error('bench --loads-only cannot run the coverage pillar.')
  const skipped = cases.filter((item) => item.coverageFiles === undefined)
  if (skipped.length === cases.length)
    throw new Error('bench --pillar coverage needs a case that declares coverageFiles.')
  if (skipped.length > 0)
    deps.log(
      `coverage: skipped ${skipped.length} ${skipped.length === 1 ? 'case' : 'cases'} without coverageFiles: ${skipped.map((item) => item.id).join(', ')}`,
    )
}
