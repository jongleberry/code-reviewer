import { join } from 'node:path'

import { BENCH_PILLARS } from '../guard.mts'
import type { EvalCase } from './cases.mts'
import type { RawResult } from './judge-all.mts'
import type { InputDeps } from './verifier-input.mts'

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
