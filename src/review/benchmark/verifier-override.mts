import { join } from 'node:path'

import { BENCH_PILLARS } from '../guard.mts'
import type { EvalCase } from './cases.mts'
import type { RawResult } from './judge-all.mts'
import type { InputDeps } from './verifier-input.mts'
import type { VerifierRaw } from './verifier-grade.mts'

/**
 * Stops `bench-verifier --record` when a case's saved pillar findings came from a `--rules-dir`
 * run: the verifier run built from them measures an experiment, so it is never recorded.
 */
export function assertNoOverrideFindings(
  cases: readonly EvalCase[],
  findingsFrom: string,
  deps: InputDeps,
): void {
  for (const item of cases) {
    for (const pillar of BENCH_PILLARS) {
      const path = join(findingsFrom, 'raw', pillar, `${item.id}.json`)
      if (
        !deps.exists(path) ||
        (JSON.parse(deps.readFile(path)) as RawResult).rulesDir === undefined
      )
        continue
      throw new Error(
        `bench-verifier --record cannot record findings from a --rules-dir run (${item.id}): an override run is an experiment and is never recorded in results.json.`,
      )
    }
  }
}

/** `{ rulesDir }` when the case's saved pillar findings came from a `--rules-dir` run, else `{}`. */
export function rulesDirOf(
  item: EvalCase,
  findingsFrom: string,
  deps: InputDeps,
): { rulesDir?: string } {
  for (const pillar of BENCH_PILLARS) {
    const path = join(findingsFrom, 'raw', pillar, `${item.id}.json`)
    if (!deps.exists(path)) continue
    const { rulesDir } = JSON.parse(deps.readFile(path)) as RawResult
    if (rulesDir !== undefined) return { rulesDir }
  }
  return {}
}

/**
 * Stops `bench-verifier --record` when a saved verifier output was made from override findings.
 * It reads what the run stored, so `--score-only` still refuses after the findings directory
 * changed or its results were replaced.
 */
export function assertSavedRulesSource(
  cases: readonly EvalCase[],
  out: string,
  deps: InputDeps,
): void {
  for (const { id } of cases) {
    const path = join(out, 'raw', `${id}.json`)
    if (!deps.exists(path)) continue
    const { rulesDir } = JSON.parse(deps.readFile(path)) as VerifierRaw & { rulesDir?: string }
    if (rulesDir === undefined) continue
    throw new Error(
      `bench-verifier --record cannot record a verifier run made from --rules-dir findings (${id}, ${rulesDir}): an override run is an experiment and is never recorded in results.json.`,
    )
  }
}
