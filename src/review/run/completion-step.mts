import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { sumCosts } from '../benchmark/usage.mts'
import { COMPLETION_PILLAR } from '../completion.mts'
import { COVERAGE_PILLAR, FILES_PER_SUBAGENT } from '../coverage.mts'
import type { CoverageReport } from './coverage-step.mts'
import { pillarReads, reviewedFiles, splitForCoverage, unreadSource } from './coverage-files.mts'
import type { ReviewedFile } from './coverage-files.mts'
import { completionScope } from './completion-prompt.mts'
import { incompleteReasons, type CompletionOutcome, type IncompleteReason } from './incomplete.mts'
import { allocate, joinCompletion, pathsOf, unique } from './completion-plan.mts'
import { canScope, runOne, type PillarsInput } from './pillars.mts'
import type { PillarResult } from './types.mts'

/** What `report.json` says of the completion pass. */
export type CompletionReport = CompletionOutcome & {
  ran: boolean
  /** Why it did not run; absent when it did. */
  reason?: string
  /** The pillars that were given a run. */
  pillars: string[]
  /** Files of a run that finished without being cut off again. */
  covered: string[]
  /** Files the subagent cap left out. */
  leftOut: string[]
  /** Files of a run that failed or was cut off again. */
  failed: string[]
  subagents: number
  costUsd: number | null
  /** costUsd covers only the calls with a known price. */
  partialCost?: true
}

export type CompletionInput = {
  /** Absent when the review has no completion setting: the pass is off. */
  settings: { maxSubagents: number; generatedPaths: readonly string[] } | undefined
  /** The pillars' own inputs: each completion run is its pillar's run, scoped to the files it missed. */
  pillars: PillarsInput
  /** What the planned pillars returned. */
  results: readonly PillarResult[]
  /** Everything judged so far, the pillars first. */
  judged: readonly PillarResult[]
  coverage: CoverageReport
}

export type CompletionRun = {
  report: CompletionReport
  /** `judged` with each completed pillar's result carrying the completion findings. */
  judged: PillarResult[]
}

/** The reason the pass gives when no pillar was cut off, which is the usual case. */
export const NOT_CUT_OFF = 'no pillar was cut off'

function stopped(input: CompletionInput, reason: string, unread: readonly string[]): CompletionRun {
  return {
    judged: [...input.judged],
    report: {
      ran: false,
      reason,
      pillars: [],
      covered: [],
      leftOut: [],
      failed: [],
      recovered: [],
      added: [],
      unread: [...unread],
      subagents: 0,
      costUsd: null,
    },
  }
}

/**
 * The completion pass of a review. When a pillar was cut off (`incompleteReasons`), a fresh run of
 * that pillar, with its own prompt, reads the changed source files the cut-off pillar did not
 * read, at most `maxSubagents` runs in all. A pillar whose runs all finished uncut is recovered:
 * its findings join its own result and its reasons move to `incomplete.recovered`. What is still
 * unread, or a run cut off again, stays in the report; nothing here holds the review.
 */
export async function runCompletion(input: CompletionInput): Promise<CompletionRun> {
  const { out, sinceSha } = input.pillars.run
  const cut = unique(incompleteReasons(input.judged).map((reason) => reason.pillar))
  if (cut.length === 0) return stopped(input, NOT_CUT_OFF, [])
  const files = reviewedFiles(out, sinceSha)
  const reads = pillarReads(input.results, files, input.pillars.tree, out)
  const options = {
    carried: input.pillars.run.carried?.files ?? [],
    generatedPaths: input.settings?.generatedPaths ?? [],
    exists: (path: string) => existsSync(join(input.pillars.tree, path)),
  }
  // What a pillar did not read, first. A pillar cut off by a long read or that said it did not finish
  // may also have opened a patch only in part, so every changed source file follows, largest first.
  const reasons = incompleteReasons(input.judged)
  const scopeOf = (pillar: string): ReviewedFile[] => {
    const found = reads.find((entry) => entry.pillar === pillar)
    const missed = unreadSource(files, found?.recorded === true ? [found] : [], options)
    if (reasons.every((reason) => reason.pillar !== pillar || reason.kind === 'timeout'))
      return missed
    const seen = new Set(pathsOf(missed))
    return [...missed, ...unreadSource(files, [], options).filter((file) => !seen.has(file.path))]
  }
  const entryOf = (pillar: string) => input.pillars.pillars.find((entry) => entry.pillar === pillar)
  const scoped = new Map(
    cut.flatMap((pillar) => {
      const entry = entryOf(pillar)
      return entry !== undefined && canScope(input.pillars, entry.pillar)
        ? [[pillar, scopeOf(pillar)] as const]
        : []
    }),
  )
  // The coverage pass runs its own subagents; the files it did not cover are what stays unread.
  const coverageUnread = cut.includes(COVERAGE_PILLAR)
    ? [...input.coverage.failed, ...input.coverage.leftOut]
    : []
  const cap = input.settings?.maxSubagents ?? 0
  if (cap === 0) {
    const reason = input.settings === undefined ? 'switched off' : 'maxSubagents is 0'
    return stopped(
      input,
      reason,
      unique([...[...scoped.values()].flatMap(pathsOf), ...coverageUnread]),
    )
  }
  const needs = new Map(
    [...scoped].flatMap(([pillar, list]) =>
      list.length === 0 ? [] : [[pillar, Math.ceil(list.length / FILES_PER_SUBAGENT)] as const],
    ),
  )
  const given = allocate(needs, cap)
  const plans = [...given].map(([pillar, count]) => ({
    pillar,
    entry: entryOf(pillar) as NonNullable<ReturnType<typeof entryOf>>,
    ...splitForCoverage(scoped.get(pillar) as ReviewedFile[], count),
  }))
  const subagents = plans.reduce((sum, plan) => sum + plan.groups.length, 0)
  const instruction = subagents === 0 ? '' : input.pillars.readPillar(COMPLETION_PILLAR)
  const finished = await Promise.all(
    plans.map(async (plan) => ({
      plan,
      runs: await Promise.all(
        plan.groups.map((group) =>
          runOne(input.pillars, plan.entry, { text: completionScope(instruction, group) }),
        ),
      ),
    })),
  )
  const recovered: string[] = []
  const added: IncompleteReason[] = []
  const covered: string[] = []
  const failed: string[] = []
  const leftOut: string[] = []
  const unread: string[] = [...coverageUnread]
  const merged = new Map<PillarResult, PillarResult>()
  for (const { plan, runs } of finished) {
    const clean = runs.map(
      (run) => run.error === undefined && incompleteReasons([run]).length === 0,
    )
    const missed = [...plan.leftOut, ...plan.groups.filter((_group, at) => !clean[at]).flat()]
    covered.push(...plan.groups.filter((_group, at) => clean[at]).flatMap(pathsOf))
    failed.push(...plan.groups.filter((_group, at) => !clean[at]).flatMap(pathsOf))
    leftOut.push(...pathsOf(plan.leftOut))
    unread.push(...pathsOf(missed))
    added.push(
      ...runs.flatMap((run) =>
        incompleteReasons([run]).map((reason) => ({
          ...reason,
          detail: `completion run: ${reason.detail}`,
        })),
      ),
    )
    if (runs.length === 0) continue
    const done = missed.length === 0
    if (done) recovered.push(plan.pillar)
    const original = input.judged.find((result) => result.pillar === plan.pillar) as PillarResult
    merged.set(original, joinCompletion(original, runs, done))
  }
  return {
    judged: input.judged.map((result) => merged.get(result) ?? result),
    report: {
      ran: subagents > 0,
      ...(subagents > 0 ? {} : { reason: 'no cut-off pillar had a source file to read' }),
      pillars: plans.map((plan) => plan.pillar),
      covered,
      leftOut,
      failed,
      recovered,
      added,
      unread: unique(unread),
      subagents,
      ...sumCosts(
        finished.flatMap(({ runs }) =>
          runs.flatMap((run) => [run.usage, ...run.failedAttempts.map((attempt) => attempt.usage)]),
        ),
      ),
    },
  }
}
