import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { StepRequest } from '../../harness/runner.mts'
import { EFFORT } from '../../harness/types.mts'
import type { Exec } from '../benchmark/exec.mts'
import { addUsage, type Usage } from '../benchmark/usage.mts'
import { COVERAGE_MAX_TURNS, COVERAGE_PILLAR } from '../coverage.mts'
import type { SkippedPillar } from '../finding.mts'
import { stepKeys, type StepModels } from '../models.mts'
import { attemptPillar } from './pillar-attempts.mts'
import { pillarCapabilities } from './pillar-capabilities.mts'
import { parsePillarOutput } from './pillar-output.mts'
import { buildPillarRunPrompt, pillarSystem, type RunDir } from './pillar-prompt.mts'
import type { RunText } from './run-text.mts'
import { PILLAR_OUTPUT_SCHEMA } from './pillar-schema.mts'
import { coverageFilesBlock } from './coverage-prompt.mts'
import {
  pillarReads,
  reviewedFiles,
  splitForCoverage,
  unopenedSource,
  type ReviewedFile,
} from './coverage-files.mts'
import { message } from './review-support.mts'
import { RUN_TIMEOUT_MS, type PillarResult } from './types.mts'

/** What `report.json` says of the coverage pass. */
export type CoverageReport = {
  ran: boolean
  /** Why it did not run; absent when it did. */
  reason?: string
  /** Files given to a subagent that answered. */
  covered: string[]
  /** Unopened files the subagent cap left out. */
  leftOut: string[]
  /** Files of a subagent that failed; they were not covered. */
  failed: string[]
  subagents: number
  costUsd: number | null
}

export type CoverageInput = {
  /** Absent when the review has no coverage setting: the pass is off. */
  settings:
    | { enabled: boolean; maxSubagents: number; generatedPaths: readonly string[] }
    | undefined
  mode: 'light' | 'full'
  run: RunDir
  tree: string
  /** What the planned pillars returned. */
  results: readonly PillarResult[]
  contract: string
  /** The fixed sentences of the prompt, from the pillars directory's `_run.md`. */
  runText: RunText
  /** The text of `coverage.md`; read only when a subagent runs. */
  readPrompt(): string
  contextFile: string | undefined
  settingsObject?: object | undefined
  models: StepModels | undefined
  exec: Exec
}

export type CoverageRun = {
  report: CoverageReport
  /** The subagents' answers as one pillar result; absent when none ran. */
  result?: PillarResult
  skipped: SkippedPillar[]
}

const none = (reason: string): CoverageRun => ({
  report: { ran: false, reason, covered: [], leftOut: [], failed: [], subagents: 0, costUsd: null },
  skipped: [],
})

function merge(runs: readonly PillarResult[]): PillarResult {
  const answered = runs.filter((run) => run.error === undefined)
  // The first answered run's model and harness, or the first run's failure when none answered.
  const lead = answered[0] ?? (runs[0] as PillarResult)
  const union = (key: 'skills' | 'reads' | 'searches') => [
    ...new Set(answered.flatMap((run) => run[key] as string[])),
  ]
  return {
    ...lead,
    skills: union('skills'),
    reads: union('reads'),
    searches: union('searches'),
    findings: answered.flatMap((run) => run.findings),
    friction: answered.flatMap((run) => run.friction ?? []),
    usage: answered.reduce<Usage | null>((total, run) => addUsage(total, run.usage), null),
    failedAttempts: runs.flatMap((run) => run.failedAttempts),
  }
}

const costOf = (result: PillarResult): number | null =>
  [result.usage, ...result.failedAttempts.map((attempt) => attempt.usage)].reduce<number | null>(
    (sum, usage) => (usage?.costUsd == null ? sum : (sum ?? 0) + usage.costUsd),
    null,
  )

/** What every coverage subagent is given as its pillar text: the prompt, then the files it covers. */
export function coveragePillarText(prompt: string, files: readonly ReviewedFile[]): string {
  return [prompt, coverageFilesBlock(files)].join('\n\n')
}

function request(input: CoverageInput, files: readonly ReviewedFile[]): StepRequest {
  return {
    prompt: buildPillarRunPrompt({
      text: input.runText,
      run: input.run,
      contextFile: input.contextFile,
      skills: [],
      pillarText: coveragePillarText(input.readPrompt(), files),
    }),
    system: pillarSystem(input.contract),
    label: 'Coverage run',
    maxTurns: COVERAGE_MAX_TURNS,
    schema: PILLAR_OUTPUT_SCHEMA,
    can: pillarCapabilities(COVERAGE_PILLAR),
    cwd: input.tree,
    timeoutMs: RUN_TIMEOUT_MS,
    effort: EFFORT[input.mode],
    addDirs: [input.run.out],
    transcript: true,
    ...(input.settingsObject === undefined ? {} : { settings: input.settingsObject }),
  }
}

/**
 * The directed coverage pass of a full review. Code lists the changed source files no pillar
 * opened, from the files each pillar's transcript shows it read, and splits them among at most
 * `maxSubagents` fresh runs. A run that fails costs only its files: they are reported as not
 * covered and listed under `skipped`. `reads.json` records what each pillar opened.
 */
export async function runCoverage(input: CoverageInput): Promise<CoverageRun> {
  const { out, sinceSha } = input.run
  if (input.mode !== 'full') return none('light review')
  const files = reviewedFiles(out, sinceSha)
  const reads = pillarReads(input.results, files, input.tree)
  const unopened = unopenedSource(files, reads, {
    carried: input.run.carried?.files ?? [],
    generatedPaths: input.settings?.generatedPaths ?? [],
    exists: (path) => existsSync(join(input.tree, path)),
  })
  writeFileSync(
    join(out, 'reads.json'),
    `${JSON.stringify({ changed: files.map((file) => file.path), pillars: reads, unopened: unopened.map((file) => file.path) }, null, 2)}\n`,
  )
  if (input.settings === undefined || !input.settings.enabled) return none('switched off')
  const unrecorded = reads.find((entry) => !entry.recorded)
  if (unrecorded !== undefined) {
    return none(
      `the ${unrecorded.pillar} pillar ran on ${unrecorded.harness ?? 'an unknown harness'}, which does not record the files it read`,
    )
  }
  if (unopened.length === 0) return none('no changed source file was left unopened')
  const { groups, leftOut } = splitForCoverage(unopened, input.settings.maxSubagents)
  const runs = await Promise.all(
    groups.map(async (group) => {
      const { result } = await attemptPillar({
        pillar: COVERAGE_PILLAR,
        model: 'sonnet',
        step: { keys: stepKeys('coverage'), fallback: 'medium' },
        request: request(input, group),
        models: input.models,
        exec: input.exec,
        attempts: 1,
        parse: (run) => parsePillarOutput(run, COVERAGE_PILLAR),
      })
      return result
    }),
  )
  const merged = merge(runs)
  mkdirSync(join(out, 'pillars'), { recursive: true })
  writeFileSync(join(out, 'pillars', 'coverage.json'), `${JSON.stringify(merged, null, 2)}\n`)
  const failedAt = runs.flatMap((run, at) => (run.error === undefined ? [] : [at]))
  const paths = (group: readonly ReviewedFile[]) => group.map((file) => file.path)
  return {
    report: {
      ran: true,
      covered: groups.flatMap((group, at) => (failedAt.includes(at) ? [] : paths(group))),
      leftOut: paths(leftOut),
      failed: failedAt.flatMap((at) => paths(groups[at] as ReviewedFile[])),
      subagents: groups.length,
      costUsd: runs.reduce<number | null>((sum, run) => {
        const cost = costOf(run)
        return cost === null ? sum : (sum ?? 0) + cost
      }, null),
    },
    result: merged,
    skipped: failedAt.map((at) => ({
      pillar: COVERAGE_PILLAR,
      reason: `Coverage run ${at + 1} of ${groups.length} failed, so ${paths(groups[at] as ReviewedFile[]).length} files were not covered: ${message(
        (runs[at] as PillarResult).error,
      )
        .split('\n')[0]
        ?.slice(0, 160)}`,
    })),
  }
}
