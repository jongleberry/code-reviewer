import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { StepRequest } from '../../harness/runner.mts'
import { EFFORT } from '../../harness/types.mts'
import type { Exec } from '../benchmark/exec.mts'
import { sumCosts } from '../benchmark/usage.mts'
import { COVERAGE_MAX_TURNS, COVERAGE_PILLAR, SECOND_LOOK_MIN_FILES } from '../coverage.mts'
import type { SkippedPillar } from '../finding.mts'
import { stepKeys, type StepModels } from '../models.mts'
import { attemptPillar } from './pillar-attempts.mts'
import { ruleSkillPrompt } from './stage-skills.mts'
import { pillarCapabilities } from './pillar-capabilities.mts'
import { parsePillarOutput } from './pillar-output.mts'
import { mergeCoverageRuns } from './coverage-merge.mts'
import { buildPillarRunPrompt, pillarSystem, type RunDir } from './pillar-prompt.mts'
import type { RunText } from './run-text.mts'
import { PILLAR_OUTPUT_SCHEMA } from './pillar-schema.mts'
import { coverageFilesBlock } from './coverage-prompt.mts'
import {
  coverageCandidates,
  pillarReads,
  reviewedFiles,
  splitForCoverage,
  unreadSource,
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
  /** Files with a patch no pillar read that the subagent cap left out. */
  leftOut: string[]
  /** Files of a subagent that failed; the pass did not read them. */
  failed: string[]
  subagents: number
  costUsd: number | null
  /** costUsd covers only the calls with a known price. */
  partialCost?: true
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

/** What every coverage subagent is given as its pillar text: the prompt, then the files it covers. */
export function coveragePillarText(prompt: string, files: readonly ReviewedFile[]): string {
  return [prompt, coverageFilesBlock(files)].join('\n\n')
}

function request(input: CoverageInput, files: readonly ReviewedFile[]): StepRequest {
  return {
    ...ruleSkillPrompt(input.run.out),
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
    contextFile: input.contextFile,
    addDirs: [input.run.out],
    transcript: true,
    ...(input.settingsObject === undefined ? {} : { settings: input.settingsObject }),
  }
}

/**
 * The directed coverage pass of a full review. Code lists the changed source files whose diff patch
 * no pillar read, from the files each pillar's transcript shows it read, adds the files they did read
 * for a large pull request (`SECOND_LOOK_MIN_FILES`), and splits them among at most `maxSubagents`
 * fresh runs. A run that fails costs only its files: they are reported as not
 * covered and listed under `skipped`. `reads.json` records which patches each pillar read.
 */
export async function runCoverage(input: CoverageInput): Promise<CoverageRun> {
  const { out, sinceSha } = input.run
  if (input.mode !== 'full') return none('light review')
  const files = reviewedFiles(out, sinceSha)
  const reads = pillarReads(input.results, files, input.tree, out)
  const eligible = {
    carried: input.run.carried?.files ?? [],
    generatedPaths: input.settings?.generatedPaths ?? [],
    exists: (path: string) => existsSync(join(input.tree, path)),
  }
  const unread = unreadSource(files, reads, eligible)
  writeFileSync(
    join(out, 'reads.json'),
    `${JSON.stringify({ changed: files.map((file) => file.path), pillars: reads, unread: unread.map(({ path, patch }) => ({ path, patch })) }, null, 2)}\n`,
  )
  const paths = (group: readonly ReviewedFile[]) => group.map((file) => file.path)
  const unrecorded = reads.find((entry) => !entry.recorded)
  if (input.settings === undefined || !input.settings.enabled) {
    return none('switched off')
  }
  // A follow-up reviews what changed since the last review, and keeps to the unread files.
  const secondLook = sinceSha === null && files.length >= SECOND_LOOK_MIN_FILES
  if (unrecorded !== undefined && !secondLook) {
    return none(
      `the ${unrecorded.pillar} pillar ran on ${unrecorded.harness ?? 'an unknown harness'}, which does not record the files it read`,
    )
  }
  const chosen = coverageCandidates(files, reads, {
    ...eligible,
    secondLook,
    recorded: unrecorded === undefined,
  })
  if (chosen.candidates.length === 0) {
    return none(
      secondLook ? 'no source file changed' : 'no changed source file had an unread patch',
    )
  }
  const { groups, leftOut } = splitForCoverage(chosen.candidates, input.settings.maxSubagents)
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
  const merged = mergeCoverageRuns(runs)
  mkdirSync(join(out, 'pillars'), { recursive: true })
  writeFileSync(join(out, 'pillars', 'coverage.json'), `${JSON.stringify(merged, null, 2)}\n`)
  const failedAt = runs.flatMap((run, at) => (run.error === undefined ? [] : [at]))
  return {
    report: {
      ran: true,
      covered: groups.flatMap((group, at) => (failedAt.includes(at) ? [] : paths(group))),
      leftOut: paths(leftOut.filter((file) => chosen.unread.includes(file))),
      failed: failedAt.flatMap((at) => paths(groups[at] as ReviewedFile[])),
      subagents: groups.length,
      ...sumCosts(
        runs.flatMap((run) => [run.usage, ...run.failedAttempts.map((attempt) => attempt.usage)]),
      ),
    },
    result: merged,
    skipped: failedAt.map((at) => ({
      pillar: COVERAGE_PILLAR,
      reason: `Coverage run ${at + 1} of ${groups.length} failed, so the coverage pass did not read ${paths(groups[at] as ReviewedFile[]).length} files: ${message(
        (runs[at] as PillarResult).error,
      )
        .split('\n')[0]
        ?.slice(0, 160)}`,
    })),
  }
}
