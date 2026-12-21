import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { firstFallback } from '../tracker/failures.mts'
import type { ReviewInput } from '../review/finding.mts'
import { actionOf, type FlagAction } from '../review/flag.mts'
import { readFrictionRows, type FrictionRow } from '../review/friction.mts'
import { reasonLines } from '../review/run/incomplete.mts'
import { readStackFile } from '../review/stack-file.mts'
import type { ReportData } from '../review/run/report.mts'

/** What the finished run's files say about how far to trust the review. */
export type RunFacts = {
  questions: number
  /** Each flag the review raised, its action defaulted to `hold`. */
  flags: Array<{ kind: string; action: FlagAction; concern: string; where?: string }>
  /** The id of the review these facts were read from; `held.json` keeps it. */
  reviewId: string | null
  /** What the model steps reported about the reviewer itself, from `report.json`; empty is the normal case. */
  friction: FrictionRow[]
  fallbacks: string[]
  partial: string[]
  truncated: string[]
  /** Why the review is incomplete and which patches were left unread; empty when it is complete. */
  incomplete: string[]
  tokens: { input: number; output: number }
}

function json<T>(out: string, name: string): T {
  return JSON.parse(readFileSync(join(out, name), 'utf8')) as T
}

/** Failures that did not stop the review but mean part of it never ran. */
function partialFailures(report: ReportData): string[] {
  const pillars = report.pillars
    .filter((pillar) => pillar.error !== undefined)
    .map((pillar) => `pillar ${pillar.pillar} failed`)
  const evidence = report.evidence
  const sources = (evidence?.sources ?? [])
    .filter((source) => source.status === 'blocked')
    .map((source) => `evidence source ${source.name} blocked`)
  return [
    ...pillars,
    ...(evidence?.error === undefined ? [] : ['evidence run failed']),
    ...sources,
    ...(report.verifier === null && report.mode !== 'approve' ? ['verifier did not run'] : []),
  ]
}

/** The patches no pillar read and no coverage subagent covered, from `reads.json`; empty when it was not written. */
function unreadPatches(out: string, report: ReportData): string[] {
  const path = join(out, 'reads.json')
  if (!existsSync(path)) return []
  const { unread = [] } = JSON.parse(readFileSync(path, 'utf8')) as {
    unread?: Array<{ path: string; patch: string }>
  }
  const covered = new Set(report.coverage?.covered ?? [])
  return unread.filter((file) => !covered.has(file.path)).map((file) => file.patch)
}

export function fallbackLines(ran: readonly unknown[]): string[] {
  return ran
    .flatMap(firstFallback)
    .map(
      ({ step, harness, fallbackFrom, kind }) =>
        `${step}: fell back from ${harness} ${fallbackFrom} (${kind})`,
    )
}

/** Reads `review.json`, `report.json`, `context.json` and `stack.json` from the run directory. */
export function runFacts(out: string): RunFacts {
  const review = json<ReviewInput>(out, 'review.json')
  const report = json<ReportData>(out, 'report.json')
  const context = json<{
    unread?: { threads: number; ownReview: boolean }
  }>(out, 'context.json')
  const skipped = (readStackFile(out)?.members ?? []).filter(
    (member) => member.diffSkipped !== undefined,
  )
  const totals = report.usageByModel.flatMap((step) => step.models)
  return {
    questions: review.questions.length,
    reviewId: review.reviewId ?? null,
    friction: readFrictionRows(report.friction),
    flags: (review.flags ?? []).map((flag) => ({
      kind: flag.kind,
      action: actionOf(flag),
      concern: flag.concern,
      ...(flag.where === undefined ? {} : { where: flag.where }),
    })),
    fallbacks: fallbackLines(report.ran ?? []),
    partial: partialFailures(report),
    truncated: [
      ...(context.unread !== undefined && context.unread.threads > 0
        ? [`${context.unread.threads} older review threads were not read`]
        : []),
      ...(context.unread?.ownReview === true
        ? ["this reviewer's earlier review was not among the reviews read"]
        : []),
      ...skipped.map((member) => `diff of stack member #${member.number} was skipped`),
    ],
    incomplete: reasonLines(report.incomplete, unreadPatches(out, report)),
    tokens: {
      input: totals.reduce((sum, model) => sum + model.inputTokens, 0),
      output: totals.reduce((sum, model) => sum + model.outputTokens, 0),
    },
  }
}
