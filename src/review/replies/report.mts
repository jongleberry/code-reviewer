import type { StepRan } from '../../harness/runner.mts'
import { knownCost, type Usage } from '../benchmark/usage.mts'
import { summarizeModels } from '../benchmark/usage-summary.mts'
import type { Verdict } from '../render.mts'
import type { ReportData } from '../run/report.mts'

/** One reply-only re-assessment, kept in `report.json` of the head it re-assessed. */
export type RepliesRecord = {
  at: string
  settled: number
  downgraded: number
  open: number
  verdictBefore: Verdict
  verdictAfter: Verdict
  /** The head had moved since the review, so the verdict was kept. */
  keptForMovedHead?: true
  /** A new review was posted because the verdict changed. */
  posted: boolean
  partialCost?: true
  costUsd: number | null
}

const money = (value: number | null) => (value === null ? 'n/a' : `$${value.toFixed(4)}`)

/** The "Replies" section of `report.md`; nothing when no re-assessment ran. */
export function renderReplies(records: readonly RepliesRecord[] | undefined): string[] {
  if (records === undefined || records.length === 0) return []
  return [
    '### Replies re-assessed',
    records
      .map(
        (record) =>
          `- ${record.at}: ${record.settled} settled, ${record.downgraded} lowered, ${record.open} still open; verdict ${record.verdictBefore} to ${record.verdictAfter}${record.posted ? ' (posted)' : ''}${record.keptForMovedHead ? ' (kept: the head moved)' : ''}; ${money(record.costUsd)}${record.partialCost ? ' (partial)' : ''}`,
      )
      .join('\n'),
  ]
}

/** The report with the re-assessment's record, and its cost under the `replies` step. */
export function withReplies(
  data: ReportData,
  record: RepliesRecord | undefined,
  usage: Usage | null,
  ran: StepRan | undefined,
): ReportData {
  const partial = usage?.partialCost && { partialCost: true as const }
  return {
    ...data,
    ...(record === undefined
      ? {}
      : { replies: [...(data.replies ?? []), { ...record, ...partial }] }),
    usageByModel: [
      ...data.usageByModel,
      {
        name: 'replies',
        models: summarizeModels(usage === null ? [] : [usage]),
        // A failed call has no reassessment record and may have no per-model breakdown.
        ...(record === undefined ? { costUsd: knownCost(usage), ...partial } : {}),
      },
    ],
    ran: [...(data.ran ?? []), ...(ran === undefined ? [] : [{ step: 'replies', ...ran }])],
  }
}
