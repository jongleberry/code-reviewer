import type { ApprovalCheck } from '../run/approval-check.mts'
import type { Verdict } from '../render.mts'
import { renderModelReports, summarizeByModel } from './model-usage.mts'

/** One saved attempt: the check's result and, once judged, which unwanted claims it raised. */
export type Attempt =
  | {
      inputs: string
      /** Hash of the starting review the attempt ran from; `--score-only` scores only a match. */
      start?: string
      check: ApprovalCheck
      /** The model and arm the check ran on; absent in an attempt saved before `--record`, which is then not recorded. */
      model?: string
      noRules?: boolean
      /** Per unwanted claim, then per expected claim: whether a finding the check added raises it. */
      graded?: { judge: string; inputs: string; raised: boolean[]; found?: boolean[] }
    }
  | { error: string }

export type CaseTally = {
  id: string
  attempts: number
  /** Attempts whose check did not finish or whose result is missing. */
  failed: number
  /** Attempts that added a finding matching an unwanted claim. */
  unwanted: number
  /** How many claims the case expects the check to add; 0 for a case that only lists unwanted ones. */
  expecting: number
  /** Attempts that added a finding for every expected claim. */
  found: number
  /** Attempts that finished but were not judged. */
  ungraded: number
  findings: number
  questions: number
  verdicts: Partial<Record<Verdict, number>>
}

/** Counts a case's attempts; `null` is an attempt that was never run. */
export function tallyCase(
  id: string,
  attempts: ReadonlyArray<Attempt | null>,
  expecting: number,
): CaseTally {
  const tally: CaseTally = {
    id,
    attempts: attempts.length,
    failed: 0,
    unwanted: 0,
    expecting,
    found: 0,
    ungraded: 0,
    findings: 0,
    questions: 0,
    verdicts: {},
  }
  for (const attempt of attempts) {
    if (attempt === null || 'error' in attempt || attempt.check.outcome === 'failed') {
      tally.failed += 1
      continue
    }
    const { check } = attempt
    tally.findings += check.findings.length
    tally.questions += check.questions.length
    tally.verdicts[check.verdictAfter] = (tally.verdicts[check.verdictAfter] ?? 0) + 1
    // A grade made before `found` existed, or for another number of expected claims, is stale.
    if (attempt.graded?.found?.length !== expecting) tally.ungraded += 1
    else {
      if (attempt.graded.raised.some(Boolean)) tally.unwanted += 1
      if (expecting > 0 && attempt.graded.found?.every(Boolean)) tally.found += 1
    }
  }
  return tally
}

const verdictsOf = (tally: CaseTally): string =>
  Object.entries(tally.verdicts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([verdict, count]) => `${verdict} ${count}`)
    .join(', ') || 'none'

/** The summary table and the usage by model, over every attempt that reported usage. */
export function renderApprovalSummary(
  tallies: readonly CaseTally[],
  model: string,
  attempts: ReadonlyArray<Attempt | null>,
): string {
  const rows = tallies.map((tally) => {
    const done = tally.attempts - tally.failed
    const note = tally.ungraded > 0 ? ` (${tally.ungraded} not graded)` : ''
    const found = tally.expecting > 0 ? `${tally.found} of ${done}${note}` : '-'
    const unwanted = `${tally.unwanted} of ${done}${note}`
    return `| ${tally.id} | ${found} | ${unwanted} | ${tally.failed} | ${tally.findings} | ${tally.questions} | ${verdictsOf(tally)} |`
  })
  const usages = attempts.map((attempt) =>
    attempt === null || 'error' in attempt ? null : attempt.check.usage,
  )
  return [
    `Approval check on ${model}.`,
    '',
    '| Case | Added the expected finding | Added an unwanted finding | Failed runs | Findings added | Questions added | Verdicts |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    renderModelReports([summarizeByModel('approval check', null, usages)]),
  ].join('\n')
}
