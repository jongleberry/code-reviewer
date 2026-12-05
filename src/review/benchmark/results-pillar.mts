import { join } from 'node:path'

import { casesForPillar, type EvalCase } from './cases.mts'
import { readCaseResult } from './case-result.mts'
import type { Pillar } from '../pillar-name.mts'
import type { PillarBenchDeps } from './cli.mts'
import type { RawResult } from './judge-all.mts'
import type { Options } from './score-all.mts'
import { experimentReason, recordRuns, type PendingRun } from './results-write.mts'
import type { RunRow } from './results-record.mts'
import type { VerdictGrade } from './expected-verdict.mts'

/** One attempt's counts: expected findings found, or 1 of 1 for a case with none and no false alarm. */
export function pillarCounts(score: {
  expected: number
  matched: number
  falseAlarms: number
  verdict?: VerdictGrade
}): Omit<RunRow, 'caseId'> {
  return {
    attempts: 1,
    passed: score.expected > 0 ? score.matched : score.falseAlarms === 0 ? 1 : 0,
    total: score.expected > 0 ? score.expected : 1,
    ...(score.verdict === undefined
      ? {}
      : { verdict: { passed: score.verdict.passed ? 1 : 0, total: 1 } }),
  }
}

/** The arm a saved result ran in, from what it records. */
function armOf(raw: { skillTool?: boolean; selected?: string[]; selectAll?: boolean }): string {
  if (raw.skillTool === false) return 'no-rules'
  if (raw.selected === undefined) return 'with-skills'
  return raw.selectAll === true ? 'with-skills-select-all' : 'with-skills-select'
}

/**
 * Merges what `bench` measured into the record at `path`. The model, arm and experiment flags come
 * from each saved result, not from the current flags, so `--score-only` cannot file an Opus or
 * control run as the normal row. A pillar whose saved results do not record the model or the
 * rules arm, or mix them, is skipped and the log names the missing field. A pillar that ran as an
 * experiment (another harness, `--shell`, `--only-path`, `--effort`, `--rounds`, `--excerpts`,
 * `--loads-only`, another model) is skipped too.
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
    const saved: Record<string, boolean> = { 'loads-only': options.loadsOnly === true }
    const models = new Set<string | undefined>()
    const arms = new Set<string | undefined>()
    for (const item of casesForPillar(cases, pillar)) {
      const result = readCaseResult(item, pillar, options.out, options.judge, deps)
      if ('error' in result) continue
      saved.harness ||= result.harness !== null
      saved.shell ||= result.shell !== null
      saved['only-path'] ||= result.onlyPath !== null
      saved.effort ||= result.effort !== null
      saved.rounds ||= result.rounds !== null
      saved.excerpts ||= result.excerpts !== null
      const raw = JSON.parse(
        deps.readFile(join(options.out, 'raw', pillar, `${item.id}.json`)),
      ) as Extract<RawResult, { findings: unknown }>
      models.add(raw.model)
      arms.add(raw.skillTool === undefined ? undefined : armOf(raw))
      rows.push({ caseId: item.id, ...pillarCounts(result.score) })
    }
    if (rows.length === 0) continue
    const missing = [
      ...(models.has(undefined) ? ['model'] : []),
      ...(arms.has(undefined) ? ['skillTool'] : []),
    ]
    if (missing.length > 0 || models.size > 1 || arms.size > 1) {
      deps.log(
        missing.length > 0
          ? `record: skipped ${pillar}, the saved results do not record ${missing.join(' and ')}`
          : `record: skipped ${pillar}, the saved results mix models or arms`,
      )
      continue
    }
    const model = [...models][0] as string
    const reason = experimentReason(saved, model)
    if (reason !== undefined) {
      deps.log(`record: skipped ${pillar}, an experiment (${reason}) that is not comparable`)
      continue
    }
    runs.push({
      step: pillar,
      arm: [...arms][0] as string,
      out: options.out,
      model,
      judge: options.judge,
      rows,
    })
  }
  await recordRuns(path, runs, deps)
}
