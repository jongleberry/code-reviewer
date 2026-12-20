import { join } from 'node:path'

import type { ExcerptsMode } from '../context/types.mts'
import type { Pillar } from '../pillar-name.mts'
import { casesForPillar, type EvalCase } from './cases.mts'
import type { BenchDeps } from './cli.mts'
import { assertBaseline, baselineNotes, compareBaseline, readBaseline } from './baseline.mts'
import { readCaseResult } from './case-result.mts'
import { renderSummaryTable, summarizePillar, type CaseScore } from './score.mts'
import { readNotes, type ReadCase } from './reads-score.mts'
import { frictionSection, type FrictionCase } from './expected-friction.mts'
import { skillNotes, type SkillCase } from './skills-score.mts'
import type { Usage } from './usage.mts'
import { renderModelReports, summarizeByModel, type ModelReport } from './model-usage.mts'
import { armOf, renderArms, summarizeLoads, type ArmSummary } from './excerpts-arm.mts'
import { armLabel, armName } from './arm-labels.mts'
import { scoreLoads } from './loads-only.mts'
import { savedEffort } from './effort-option.mts'
import type { BenchEffort } from '../../harness/types.mts'
import { otherHarness } from './harness-option.mts'
import { grantedOnlyPath, onlyPathNote } from './only-path-option.mts'
import {
  rulesGroupsLabel,
  rulesGroupsNote,
  type RulesGroupsRecord,
} from './rules-groups-option.mts'
import { assertOneRulesSource, rulesDirNote } from './rules-dir.mts'
import type { Options } from './score-options.mts'
import { grantedShell, shellNote } from './shell-option.mts'
import { renderCostTable } from './usage-summary.mts'
import { gradeLines } from './expected-findings.mts'
import { harnessLines } from './harness-models.mts'

export type { Options }

export function scoreAll(
  cases: EvalCase[],
  pillars: Pillar[],
  options: Options,
  deps: BenchDeps,
): string {
  const { out, judge, baseline: control } = options
  if (options.loadsOnly === true) return scoreLoads(cases, pillars, out, deps)
  if (control !== undefined) assertBaseline(cases, pillars, control, deps)
  const savedModels: Array<string | null> = []
  const sources: Array<string | undefined> = []
  const report = pillars.map((pillar) => {
    const scores: CaseScore[] = []
    const skillCases: SkillCase[] = []
    const readCases: ReadCase[] = []
    const frictionCases: FrictionCase[] = []
    const errors: string[] = []
    const tools: boolean[] = []
    const usages: Usage[] = []
    const runUsages: Array<Usage | null> = []
    const arms: Array<ExcerptsMode | null> = []
    const loads: Array<number | null> = []
    const harnesses: Array<string | null> = []
    const shells: Array<string[] | null> = []
    const onlyPaths: Array<string[] | null> = []
    const efforts: Array<BenchEffort | null> = []
    const overrides: Array<string | undefined> = []
    const splits: Array<{ caseId: string; record: RulesGroupsRecord | null }> = []
    for (const item of casesForPillar(cases, pillar)) {
      const result = readCaseResult(item, pillar, out, judge, deps)
      runUsages.push(result.usage)
      arms.push(result.excerpts)
      harnesses.push(result.harness)
      // A case that was never run records nothing, which is not a different arm.
      if (!('error' in result) || result.error !== 'not run') {
        shells.push(result.shell)
        onlyPaths.push(result.onlyPath)
        efforts.push(result.effort)
        splits.push({ caseId: item.id, record: result.rulesGroups })
      }
      if (result.usage !== null) usages.push(result.usage)
      if ('error' in result) {
        errors.push(`${item.id}: ${result.error}`)
        continue
      }
      scores.push(result.score)
      savedModels.push(result.provenance.model ?? null)
      loads.push(result.skillLoads)
      overrides.push(result.provenance.rulesDir)
      tools.push(result.skillTool)
      if (result.skillCase !== null) skillCases.push(result.skillCase)
      if (result.readCase !== null) readCases.push(result.readCase)
      if (result.frictionCase !== null) frictionCases.push(result.frictionCase)
    }
    const available = tools.length === 0 ? null : tools.some(Boolean)
    const summary = summarizePillar(pillar, scores, skillCases, available, usages)
    // The flag, else what the saved results record, so a `--score-only` still labels a Codex row.
    const ranOn =
      otherHarness(options.harness) ??
      harnesses.map((name) => otherHarness(name ?? undefined)).find(Boolean)
    if (ranOn !== undefined) summary.harness = ranOn
    const granted = grantedShell(options.shell, shells)
    if (granted !== undefined) summary.shell = granted
    const shown = grantedOnlyPath(options.onlyPath, onlyPaths)
    if (shown !== undefined) summary.onlyPath = shown
    if (pillar === 'rules') Object.assign(summary, rulesGroupsLabel(options.rulesGroups, splits))
    // The flag, else what the saved results record, so a `--score-only` still labels an override run.
    sources.push(...overrides, ...(options.rules === undefined ? [] : [options.rules.dir]))
    const overridden = options.rules?.dir ?? overrides.find((dir) => dir !== undefined)
    if (overridden !== undefined) Object.assign(summary, { rulesDir: overridden, override: true })
    const level = savedEffort(options.effort, efforts)
    if (level !== undefined) summary.effort = level
    if (control !== undefined)
      summary.baseline = compareBaseline(
        skillCases,
        readBaseline(cases, pillar, control, judge, deps),
      )
    const models: ModelReport[] = [summarizeByModel(pillar, armName(options.noRules), runUsages)]
    if (ranOn !== undefined) models[0] = { ...(models[0] as ModelReport), harness: ranOn }
    if (control !== undefined) {
      const controlUsages = casesForPillar(cases, pillar).map(
        (item) => readCaseResult(item, pillar, control, judge, deps).usage,
      )
      models.push(summarizeByModel(pillar, armName(true), controlUsages))
    }
    const arm: ArmSummary = { excerpts: armOf(arms), skillLoads: summarizeLoads(loads) }
    return { summary, scores, skillCases, readCases, frictionCases, errors, models, arm }
  })
  // One check across pillars: a summary pools them, so results from two sources are not one experiment.
  assertOneRulesSource(`The results in ${out}`, sources)
  // Only an `--excerpts` run records its arm, so a plain run's summary.json and table are unchanged.
  const armed = report.some((entry) => entry.arm.excerpts !== null)
  const saved = report.map(({ arm, ...entry }) => (armed ? { ...entry, ...arm } : entry))
  deps.writeFile(join(out, 'summary.json'), `${JSON.stringify(saved, null, 2)}\n`)
  const errorLines = report.flatMap((entry) =>
    entry.errors.map((line) => `- ${entry.summary.pillar} ${line}`),
  )
  const notes = skillNotes(
    report.map((entry) => ({
      pillar: entry.summary.pillar,
      skills: entry.summary.skills,
      skillCases: entry.skillCases,
    })),
  )
  const readLines = readNotes(
    report.map((entry) => ({ pillar: entry.summary.pillar, readCases: entry.readCases })),
  )
  const controlNotes = baselineNotes(
    report.map((entry) => ({ pillar: entry.summary.pillar, baseline: entry.summary.baseline })),
  )
  const ranOn = [...new Set(report.map((entry) => entry.summary.harness).filter(Boolean))]
  const shelled = report.find((entry) => entry.summary.shell !== undefined)?.summary.shell
  const onlyShown = report.find((entry) => entry.summary.onlyPath !== undefined)?.summary.onlyPath
  const split = report.find((entry) => entry.summary.rulesGroups !== undefined)?.summary.rulesGroups
  const overriddenDir = report.find((entry) => entry.summary.rulesDir !== undefined)?.summary
    .rulesDir
  const levels = [...new Set(report.map((entry) => entry.summary.effort).filter(Boolean))]
  const matching = judge === undefined ? 'file and line' : `claims judged by ${judge}`
  const markdown = [
    ...harnessLines(ranOn, savedModels),
    ...(overriddenDir === undefined ? [] : [rulesDirNote(overriddenDir)]),
    ...(shelled === undefined ? [] : [shellNote(shelled)]),
    ...(onlyShown === undefined ? [] : [onlyPathNote(onlyShown)]),
    ...(split === undefined ? [] : [rulesGroupsNote(split)]),
    ...(levels.length === 0
      ? []
      : [
          `Effort: pillar agent at ${levels.join(', ')}; not what a review uses, so these rows are not comparable with normal rows.`,
        ]),
    `Matching: ${matching}.${armed ? ` Excerpts: ${armLabel(report)}.` : ''}`,
    renderSummaryTable(report.map((entry) => entry.summary)),
    ...gradeLines(report.map((entry) => entry.summary)),
    'Cost (runs with recorded usage):',
    renderCostTable(report.map((entry) => entry.summary)),
    ...renderArms(report.map((entry) => ({ pillar: entry.summary.pillar, arm: entry.arm }))),
    'Tokens by model (each figure is total / per run; Runs is using the model of covered of expected):',
    renderModelReports(report.flatMap((entry) => entry.models)),
    // A harness that reports no loaded skills would list every expected skill as missing.
    ...(notes.length > 0 && ranOn.length === 0 ? ['Skills:', notes.join('\n')] : []),
    ...(readLines.length > 0 ? ['Reads:', readLines.join('\n')] : []),
    ...frictionSection(report),
    ...(controlNotes.length > 0 ? ['Control:', controlNotes.join('\n')] : []),
    ...(errorLines.length > 0 ? ['Errors and skipped runs:', errorLines.join('\n')] : []),
  ].join('\n\n')
  deps.writeFile(join(out, 'summary.md'), `${markdown}\n`)
  return markdown
}
