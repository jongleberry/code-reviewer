import { join } from 'node:path'

import { isCalendarDate } from './results-date.mts'
import {
  measuredRun,
  readRecord,
  recordRuns,
  type Measured,
  type RecordDeps,
  stampNow,
  type RunStamp,
} from './results-write.mts'

/**
 * What `bench-replies` saves in `summary.json`: the model it ran on, when it ran (absent when git
 * could not name the commit, or in a summary saved before the stamp was kept), and every attempt.
 */
export type RepliesSaved = {
  model: string
  /** The judge model that graded replies the word match failed; absent for pure word matching. */
  judge?: string
  ranAt?: RunStamp
  scores: RecordedAttempt[]
}

/** What recording reads of an attempt; `bench-replies` and its `--operator` mode save more. */
export type RecordedAttempt = { caseId: string; pass: boolean }

/**
 * The summary a live run saves: its model, its attempts, and when it ran, so recording it later
 * keeps that date and commit. With no commit git can name, the stamp is left out.
 */
export async function repliesSaved(
  model: string,
  scores: RecordedAttempt[],
  deps: RecordDeps,
  judge?: string,
): Promise<RepliesSaved> {
  const ranAt = await stampNow(deps).catch(() => undefined)
  return {
    model,
    ...(judge === undefined ? {} : { judge }),
    ...(ranAt === undefined ? {} : { ranAt }),
    scores,
  }
}

/** One case's counts: attempts that passed of the attempts made, a failed call counting as a fail. */
export function repliesMeasured(saved: RepliesSaved): Measured[] {
  const byCase = new Map<string, RecordedAttempt[]>()
  for (const score of saved.scores)
    byCase.set(score.caseId, [...(byCase.get(score.caseId) ?? []), score])
  return [...byCase].map(([caseId, scores]) => ({
    caseId,
    model: saved.model,
    arm: 'with-skills',
    judge: saved.judge,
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
  await recordRuns(path, run === undefined ? [] : [run], deps, saved.ranAt)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * A saved summary that can be recorded: its model, when it ran, and attempts each with a case id
 * and a boolean pass. A hand-edited or older file stops the command instead of writing counts:
 * one with no `ranAt` cannot say when it ran, and recording it as today would replace newer rows.
 */
function savedSummary(raw: unknown, file: string): RepliesSaved {
  const fail = (what: string) => new Error(`bench-replies --record-only: ${file} ${what}.`)
  if (!isRecord(raw) || typeof raw.model !== 'string') throw fail('has no model')
  const { ranAt, scores } = raw
  const stamped =
    isRecord(ranAt) &&
    typeof ranAt.date === 'string' &&
    isCalendarDate(ranAt.date) &&
    typeof ranAt.commit === 'string' &&
    /^[0-9a-f]{7,40}$/u.test(ranAt.commit)
  if (!stamped)
    throw fail('does not say when it ran (ranAt); record it from a live run with --record')
  const valid = (score: unknown) =>
    isRecord(score) && typeof score.caseId === 'string' && typeof score.pass === 'boolean'
  if (!Array.isArray(scores) || !scores.every(valid))
    throw fail('has scores without a case id and a boolean pass')
  return raw as RepliesSaved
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
  const saved = savedSummary(JSON.parse(deps.readFile(file)) as unknown, file)
  // As a live `--case` run does: only the named cases are recorded.
  for (const id of cases)
    if (!saved.scores.some((score) => score.caseId === id))
      throw new Error(`bench-replies --record-only: no case ${id} in ${file}.`)
  const scores =
    cases.length === 0 ? saved.scores : saved.scores.filter((s) => cases.includes(s.caseId))
  await recordRepliesRun(path, { ...saved, scores }, out, deps)
}
