import type { StepRan } from '../../harness/runner.mts'
import type { EvidenceReport } from './evidence-types.mts'
import type { PillarResult, SkillChoice } from './types.mts'

/** Which harness and model ran a step, and how long it waited on rate limits first. */
export type RanRow = StepRan & {
  step: string
  /** Only present in saved reports from older runs. */
  partialRules?: true
}

// A custom pillar can share a name with a review step. Pillar names cannot contain dots.
export function pillarStep(name: string): string {
  return ['selection', 'learnings', 'verifier', 'evidence'].includes(name) ? `pillar.${name}` : name
}

/** One row per step that ran, in review order; a step whose record is absent (an older run) has none. */
export function ranRows(input: {
  skillSelection: SkillChoice
  learnings?: { ran?: StepRan } | undefined
  pillars: readonly PillarResult[]
  verifier: { ran?: StepRan | undefined } | undefined
  evidence?: EvidenceReport | undefined
}): RanRow[] {
  const steps: Array<[string, StepRan | undefined]> = [
    ['selection', input.skillSelection.ran],
    ['learnings', input.learnings?.ran],
    ...input.pillars.map((pillar): [string, StepRan | undefined] => [
      pillarStep(pillar.pillar),
      pillar.ran,
    ]),
    ['verifier', input.verifier?.ran],
    ['evidence', input.evidence?.ran],
  ]
  return steps.flatMap(([step, ran]) => (ran === undefined ? [] : [{ step, ...ran }]))
}

function limitations(
  row: Pick<
    RanRow,
    | 'toolsUnenforced'
    | 'webOmitted'
    | 'shellPrefixesUnenforced'
    | 'truncatedReviewInput'
    | 'partialRules'
  >,
): string {
  return [
    ...(row.toolsUnenforced ? ['No-tools restriction unenforced'] : []),
    ...(row.webOmitted ? ['Web references omitted'] : []),
    ...(row.shellPrefixesUnenforced ? ['Shell prefixes unenforced'] : []),
    ...(row.partialRules ? ['Partial rules in prompt'] : []),
    ...(row.truncatedReviewInput ? ['Review input possibly truncated'] : []),
  ].join(', ')
}

/** The "Models" table of `report.md`; nothing when no step recorded its model. */
export function renderRan(rows: readonly RanRow[]): string[] {
  if (rows.length === 0) return []
  const notes = rows.flatMap((row) =>
    (row.skipped ?? []).map((skip) => {
      const note = limitations(skip)
      return `- ${row.step}: skipped ${skip.harness} ${skip.model}: ${skip.why}${note ? ` (${note})` : ''}`
    }),
  )
  return [
    '### Models',
    [
      '| Step | Harness | Model | Waited on rate limits | Limitations |',
      '| --- | --- | --- | --- | --- |',
      ...rows.map(
        (row) =>
          `| ${row.step} | ${row.harness}${row.killedAfterResult ? ' (CLI hung after result)' : ''} | ${row.model} | ${Math.round(row.waitedMs / 1000)}s | ${limitations(row) || '—'} |`,
      ),
    ].join('\n'),
    ...(notes.length > 0 ? [notes.join('\n')] : []),
  ]
}
