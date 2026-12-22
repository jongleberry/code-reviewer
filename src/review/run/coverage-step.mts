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
  reviewedFiles,
  sourceFiles,
  splitForCoverage,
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
  /** Source files the subagent cap left out. */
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
 * The second look of a full review whose diff has at least `SECOND_LOOK_MIN_FILES` changed files.
 * Code splits the changed source files, largest first, among at most `maxSubagents` fresh runs. A
 * run that fails costs only its files: they are reported as not covered and listed under `skipped`.
 */
export async function runCoverage(input: CoverageInput): Promise<CoverageRun> {
  const { out, sinceSha } = input.run
  if (input.mode !== 'full') return none('light review')
  if (input.settings === undefined || !input.settings.enabled) return none('switched off')
  const files = reviewedFiles(out, sinceSha)
  if (files.length < SECOND_LOOK_MIN_FILES) {
    return none(`fewer than ${SECOND_LOOK_MIN_FILES} changed files`)
  }
  const chosen = sourceFiles(files, {
    carried: input.run.carried?.files ?? [],
    generatedPaths: input.settings.generatedPaths,
    exists: (path) => existsSync(join(input.tree, path)),
  })
  if (chosen.length === 0) return none('no source file changed')
  const paths = (group: readonly ReviewedFile[]) => group.map((file) => file.path)
  const { groups, leftOut } = splitForCoverage(chosen, input.settings.maxSubagents)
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
      leftOut: paths(leftOut),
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
