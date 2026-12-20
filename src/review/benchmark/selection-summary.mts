import { join } from 'node:path'

import type { EvalCase } from './cases.mts'
import type { BenchDeps } from './cli.mts'
import { summarizeByModel } from './model-usage.mts'
import { selectionMeasured, type SavedChoice } from './results-selection.mts'
import type { StepRow } from './results-write.mts'
import { assertOneRulesSource, rulesDirNote } from './rules-dir.mts'
import {
  renderSelection,
  scoreSelectionCase,
  summarizeSelection,
  type SelectionCaseScore,
} from './selection-score.mts'
import {
  scoreSelectionTargetCase,
  summarizeSelectionTargets,
  type TargetCaseScore,
} from './selection-targets.mts'
import { summarizeUsage } from './usage-summary.mts'
import type { Usage } from './usage.mts'

export const rawPath = (out: string, id: string, attempt: number) =>
  join(out, 'raw', id, `${attempt}.json`)

const readChoice = (path: string, deps: BenchDeps): SavedChoice | undefined =>
  deps.exists(path) ? (JSON.parse(deps.readFile(path)) as SavedChoice) : undefined

/**
 * Scores the saved attempts and writes `summary.json` and `summary.md`; returns the totals line
 * and each case's counts for `--record`.
 */
export function scoreAll(
  cases: EvalCase[],
  options: { out: string; attempts: number },
  deps: BenchDeps,
): { line: string; rows: StepRow[] } {
  const scores: SelectionCaseScore[] = []
  const targetScores: TargetCaseScore[] = []
  const usages: Usage[] = []
  const runs: Array<Usage | null> = []
  const rows: StepRow[] = []
  const sources: Array<string | undefined> = []
  for (const item of cases) {
    const choices = Array.from({ length: options.attempts }, (_, index) =>
      readChoice(rawPath(options.out, item.id, index + 1), deps),
    )
    for (const choice of choices) {
      if (choice !== undefined) sources.push(choice.rulesDir)
      runs.push(choice?.usage ?? null)
      if (choice?.usage) usages.push(choice.usage)
    }
    const skills =
      item.expectedSkills === undefined
        ? undefined
        : scoreSelectionCase(item.id, item.expectedSkills, choices, item.unwantedSkills)
    if (skills !== undefined) scores.push(skills)
    const targeted =
      item.expectedTargets === undefined && item.unwantedTargets === undefined
        ? undefined
        : scoreSelectionTargetCase(
            item.id,
            item.expectedTargets ?? [],
            item.unwantedTargets ?? [],
            choices,
          )
    if (targeted !== undefined) targetScores.push(targeted)
    rows.push(...selectionMeasured(choices, skills, targeted))
  }
  assertOneRulesSource(`The selection results in ${options.out}`, sources)
  const rulesDir = sources[0]
  const summary = summarizeSelection(scores)
  const targets = summarizeSelectionTargets(targetScores)
  const usage = summarizeUsage(usages)
  const models = summarizeByModel('selection', null, runs)
  const json = {
    summary,
    scores,
    ...(targets === null ? {} : { targets, targetScores }),
    models: [models],
    ...(rulesDir === undefined ? {} : { rulesDir, override: true }),
    costUsd: usage.totalCostUsd,
    ...(usage.partialCost && { partialCost: true }),
  }
  deps.writeFile(join(options.out, 'summary.json'), `${JSON.stringify(json, null, 2)}\n`)
  const path = join(options.out, 'summary.md')
  deps.writeFile(
    path,
    `${rulesDir === undefined ? '' : `${rulesDirNote(rulesDir)}\n\n`}${renderSelection(scores, summary, usages, models, targetScores, targets)}\n`,
  )
  const { cases: total, attempts, hits, hitRate, meanSelected, errors, notRun } = summary
  const line = JSON.stringify({
    summary: path,
    cases: total,
    attempts,
    hits,
    hitRate,
    meanSelected,
    errors,
    notRun,
    ...(summary.unwanted === null ? {} : { unwanted: summary.unwanted }),
    ...(targets === null ? {} : { targets }),
    costUsd: usage.totalCostUsd,
    ...(usage.partialCost && { partialCost: true }),
    ...(rulesDir === undefined ? {} : { rulesDir }),
  })
  return { line, rows }
}
