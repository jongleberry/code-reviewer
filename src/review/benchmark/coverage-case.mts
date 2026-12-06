import { join } from 'node:path'

import { diffFileName, splitDiff } from '../diff-files.mts'
import { ReviewError } from '../finding.mts'
import type { ReviewedFile } from '../run/coverage-files.mts'
import { unquoteGitPath } from '../sql-scan.mts'
import { COVERAGE_PILLAR, FILES_PER_SUBAGENT } from '../coverage.mts'
import type { EvalCase, ExpectedFinding } from './cases.mts'
import type { BenchDeps } from './cli.mts'
import { COMPARISON_PILLAR } from './pillar-applies.mts'
import { CONTEXT_DIR } from './snapshot-context.mts'

/** The unopened changed paths a case hands the coverage step; `bench --pillar coverage` runs the cases that declare it. */
export type CoverageFields = { coverageFiles?: string[] }

/** Parses a case's optional `coverageFiles`: a non-empty list of distinct changed paths. */
export function parseCoverageFiles(value: unknown, where: string): string[] | undefined {
  if (value === undefined) return undefined
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some((path) => typeof path !== 'string' || path.length === 0) ||
    value.length > FILES_PER_SUBAGENT ||
    new Set(value).size !== value.length
  )
    throw new ReviewError(
      `${where}: coverageFiles must be a non-empty list of at most ${FILES_PER_SUBAGENT} distinct file paths`,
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

/** The `coverageFiles` of a case: fixture cases only, and required by a case that expects a coverage finding. */
export function parseCoverageCase(
  raw: Record<string, unknown>,
  expected: readonly ExpectedFinding[],
  fixture: boolean,
  where: string,
): CoverageFields {
  const coverageFiles = parseCoverageFiles(raw.coverageFiles, where)
  if (coverageFiles !== undefined && !fixture)
    throw new ReviewError(
      `${where}: coverageFiles needs a fixture case, which holds the diff it names`,
    )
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
