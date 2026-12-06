import { join } from 'node:path'

import type { RepliesScore } from './replies-cli.mts'
import {
  measuredRun,
  readRecord,
  recordRuns,
  type Measured,
  type RecordDeps,
} from './results-write.mts'

/** What `bench-replies` saves in `summary.json`: the model it ran on and every graded attempt. */
export type RepliesSaved = { model: string; scores: RepliesScore[] }

/** One case's counts: attempts that passed of the attempts made, a failed call counting as a fail. */
export function repliesMeasured(saved: RepliesSaved): Measured[] {
  const byCase = new Map<string, RepliesScore[]>()
  for (const score of saved.scores)
    byCase.set(score.caseId, [...(byCase.get(score.caseId) ?? []), score])
  return [...byCase].map(([caseId, scores]) => ({
    caseId,
    model: saved.model,
    arm: 'with-skills',
    counts: {
      attempts: scores.length,
      passed: scores.filter((score) => score.pass).length,
      total: scores.length,
    },
  }))
}

/** Merges what `bench-replies` measured into the record at `path`; another model is skipped. */
export async function recordRepliesRun(
  path: string,
  saved: RepliesSaved,
  out: string,
  deps: RecordDeps,
): Promise<void> {
  const run = measuredRun('replies', 'arm', repliesMeasured(saved), out, deps.log)
  await recordRuns(path, run === undefined ? [] : [run], deps)
}

/** Records the `summary.json` a finished `bench-replies` run left in `out`, with no model call. */
export async function recordSavedReplies(
  path: string,
  out: string,
  cases: readonly string[],
  deps: RecordDeps,
): Promise<void> {
  readRecord(path, deps)
  const file = join(out, 'summary.json')
  if (!deps.exists(file))
    throw new Error(`bench-replies --record-only: no saved summary at ${file}.`)
  const saved = JSON.parse(deps.readFile(file)) as RepliesSaved
  // As a live `--case` run does: only the named cases are recorded.
  for (const id of cases)
    if (!saved.scores.some((score) => score.caseId === id))
      throw new Error(`bench-replies --record-only: no case ${id} in ${file}.`)
  const scores =
    cases.length === 0 ? saved.scores : saved.scores.filter((s) => cases.includes(s.caseId))
  await recordRepliesRun(path, { ...saved, scores }, out, deps)
}
