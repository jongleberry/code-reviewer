import { casesForPillar, type EvalCase } from './cases.mts'
import { readCaseResult } from './case-result.mts'
import { COVERAGE_PILLAR } from '../coverage.mts'
import type { Pillar } from '../pillar-name.mts'
import type { PillarBenchDeps } from './cli.mts'
import type { Options } from './score-all.mts'
import { experimentReason, recordRuns, singleRun, type PendingRun } from './results-write.mts'
import type { RunRow } from './results-record.mts'
import type { VerdictGrade } from './expected-verdict.mts'
import type { FindingChecksGrade } from './expected-findings.mts'

/** One attempt's counts: expected findings found, or 1 of 1 for a case with none and no false alarm. */
export function pillarCounts(score: {
  expected: number
  matched: number
  falseAlarms: number
  verdict?: VerdictGrade
  findingChecks?: FindingChecksGrade
}): Omit<RunRow, 'caseId'> {
  return {
    attempts: 1,
    passed: score.expected > 0 ? score.matched : score.falseAlarms === 0 ? 1 : 0,
    total: score.expected > 0 ? score.expected : 1,
    ...(score.verdict === undefined
      ? {}
      : { verdict: { passed: score.verdict.passed ? 1 : 0, total: 1 } }),
    ...(score.findingChecks === undefined
      ? {}
      : { findingChecks: { passed: score.findingChecks.passed ? 1 : 0, total: 1 } }),
  }
}

/** The arm a saved result ran in, from what it records. */
function armOf(result: {
  skillTool: boolean
  provenance: { selected?: string[]; selectAll?: boolean }
}) {
  if (!result.skillTool) return 'no-rules'
  if (result.provenance.selected === undefined) return 'with-skills'
  return result.provenance.selectAll === true ? 'with-skills-select-all' : 'with-skills-select'
}

/**
 * Merges what `bench` measured into the record at `path`. The model, arm and experiment flags come
 * from each saved result, not from the current flags, so `--score-only` cannot file an Opus or
 * control run as the normal row. A pillar whose saved results do not record the model or the
 * rules arm, or mix them, is skipped and the log names the missing field. A pillar that ran as an
 * experiment (another harness, `--shell`, `--only-path`, `--rules-groups`, `--effort`, `--excerpts`,
 * `--loads-only`, `--rules-dir`, another model) is skipped too.
 */
export async function recordPillarRuns(
  path: string,
  cases: readonly EvalCase[],
  pillars: readonly Pillar[],
  options: Options,
  deps: PillarBenchDeps,
): Promise<void> {
  const runs: PendingRun[] = []
  for (const pillar of pillars) {
    const rows: RunRow[] = []
    const saved: Record<string, boolean> = {}
    const models = new Set<string | undefined>()
    const arms = new Set<string | undefined>()
    for (const item of casesForPillar(cases, pillar)) {
      // A coverage case on another pillar is the comparison arm: a control, not that pillar's measurement.
      if (item.coverageFiles !== undefined && pillar !== COVERAGE_PILLAR) continue
      const result = readCaseResult(item, pillar, options.out, options.judge, deps)
      if ('error' in result) continue
      saved.harness ||= result.harness !== null
      saved.shell ||= result.shell !== null
      saved['only-path'] ||= result.onlyPath !== null
      saved['rules-groups'] ||= result.rulesGroups !== null
      saved.effort ||= result.effort !== null
      saved.excerpts ||= result.excerpts !== null
      saved['loads-only'] ||= result.provenance.loadsOnly === true
      saved['rules-dir'] ||= result.provenance.rulesDir !== undefined
      models.add(result.provenance.model)
      arms.add(armOf(result))
      rows.push({ caseId: item.id, ...pillarCounts(result.score) })
    }
    if (rows.length === 0) continue
    const run = singleRun(pillar, 'model', models, arms)
    if (typeof run === 'string') {
      deps.log(run)
      continue
    }
    const { model, arm } = run
    const reason = experimentReason(saved, model)
    if (reason !== undefined) {
      deps.log(`record: skipped ${pillar}, an experiment (${reason}) that is not comparable`)
      continue
    }
    runs.push({
      step: pillar,
      arm,
      out: options.out,
      model,
      judge: options.judge,
      rows,
    })
  }
  await recordRuns(path, runs, deps)
}
