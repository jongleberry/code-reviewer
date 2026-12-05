import { casesForPillar, type EvalCase } from './cases.mts'
import { readCaseResult } from './case-result.mts'
import type { Pillar } from '../pillar-name.mts'
import type { PillarBenchDeps } from './cli.mts'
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

function armOf(options: Options): string {
  if (options.noRules) return 'no-rules'
  if (!options.select) return 'with-skills'
  return options.selectAllPillars === true ? 'with-skills-select-all' : 'with-skills-select'
}

/**
 * Merges what `bench` measured into the record at `path`. A pillar that ran as an experiment
 * (another harness, `--shell`, `--only-path`, `--effort`, `--rounds`, `--excerpts`, another model)
 * is skipped, whether its flag is given now or only saved on its results (`--score-only`).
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
    for (const item of casesForPillar(cases, pillar)) {
      const result = readCaseResult(item, pillar, options.out, options.judge, deps)
      saved.harness ||= result.harness !== null
      saved.shell ||= result.shell !== null
      saved['only-path'] ||= result.onlyPath !== null
      saved.effort ||= result.effort !== null
      saved.rounds ||= result.rounds !== null
      saved.excerpts ||= result.excerpts !== null
      if (!('error' in result)) rows.push({ caseId: item.id, ...pillarCounts(result.score) })
    }
    const reason = experimentReason(
      {
        harness: options.harness,
        shell: options.shell,
        'only-path': options.onlyPath,
        effort: options.effort,
        rounds: options.rounds,
        excerpts: options.excerpts,
        'loads-only': options.loadsOnly,
        ...saved,
      },
      options.model,
    )
    if (reason !== undefined) {
      deps.log(`record: skipped ${pillar}, an experiment (${reason}) that is not comparable`)
      continue
    }
    runs.push({
      step: pillar,
      arm: armOf(options),
      out: options.out,
      model: options.model,
      judge: options.judge,
      rows,
    })
  }
  await recordRuns(path, runs, deps)
}
