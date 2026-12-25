import { join, resolve } from 'node:path'

import { ReviewError } from '../finding.mts'
import type { Pillar } from '../pillar-name.mts'
import { SPLIT_PILLARS, splitDiffRanges, type DiffRange } from '../run/diff-ranges.mts'
import type { PillarOutput } from '../run/pillar-output.mts'
import { dedupeFindings } from '../run/range-merge.mts'
import type { EvalCase } from './cases.mts'
import { hasSinceDiff } from './followup-prompt.mts'
import { runInGroups } from './group-merge.mts'
import type { RulesGroupsMode } from './rules-groups-option.mts'
import { CONTEXT_DIR } from './snapshot-context.mts'

/** The size a case's diff is split at, in place of the live sizes, so that a small fixture splits. */
export type RangeField = { rangeBytes?: number }

/** One range of a case's diff, and the index of every changed file of the pull request. */
export type CaseRange = DiffRange & { whole: string }

/** Parses a case's optional `rangeBytes`: a positive integer. */
export function parseRangeBytes(value: unknown, where: string): RangeField {
  if (value === undefined) return {}
  if (!Number.isInteger(value) || (value as number) < 1)
    throw new ReviewError(`${where}: rangeBytes must be a positive integer`)
  return { rangeBytes: value as number }
}

/**
 * Splits the diff a case's pillars review with the live splitter, at the case's `rangeBytes`.
 * Undefined when the case declares none or no split pillar runs. A run that would not show the
 * ranges stops here, before any model call.
 */
export function stageCaseRanges(
  item: EvalCase,
  pillars: readonly Pillar[],
  dir: string,
  rulesGroups?: RulesGroupsMode,
): CaseRange[] | undefined {
  const { rangeBytes } = item
  if (rangeBytes === undefined || !pillars.some((name) => SPLIT_PILLARS.includes(name)))
    return undefined
  if (rulesGroups !== undefined)
    throw new Error(`bench --rules-groups cannot run case ${item.id}, which declares rangeBytes.`)
  const out = resolve(dir, CONTEXT_DIR)
  const sinceSha = hasSinceDiff(item.followUp) ? item.followUp.previous.sha : null
  const ranges = splitDiffRanges({ out, sinceSha }, [], { split: rangeBytes, range: rangeBytes })
  if (ranges === undefined || ranges.length < 2)
    throw new Error(`${item.id}: the diff is one range at rangeBytes ${rangeBytes}.`)
  return ranges.map((range) => ({ ...range, whole: join(out, 'files.md') }))
}

/**
 * Runs a pillar once per range of the case, or once over the whole diff for a pillar or a case
 * that is not split, and merges the answers; a finding two ranges raise counts once, as in a review.
 */
export async function runCaseRanges<Output extends PillarOutput>(
  pillar: Pillar,
  ranges: readonly CaseRange[] | undefined,
  run: (range?: CaseRange) => Promise<Output>,
): Promise<PillarOutput | Output> {
  if (ranges === undefined || !SPLIT_PILLARS.includes(pillar)) return run()
  const merged = await runInGroups(ranges, run)
  return { ...merged, findings: dedupeFindings(merged.findings) }
}
