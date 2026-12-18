import { join } from 'node:path'

import type { Pillar } from '../pillar-name.mts'
import { casesForPillar, type EvalCase } from './cases.mts'
import type { BenchDeps } from './cli.mts'
import type { RawResult } from './judge-all.mts'
import { savedRulesGroups, type RulesGroupsMode } from './rules-groups-option.mts'

/**
 * Checks the saved `rules` results against `--rules-groups` before anything is judged, so a mixed
 * directory or a flag that differs from what the results record stops the run before judge calls
 * are paid for.
 */
export function checkRulesGroups(
  cases: readonly EvalCase[],
  pillars: readonly Pillar[],
  flag: RulesGroupsMode | undefined,
  out: string,
  deps: Pick<BenchDeps, 'exists' | 'readFile'>,
): void {
  if (!pillars.includes('rules')) return
  const saved = casesForPillar(cases, 'rules')
    .map((item) => join(out, 'raw', 'rules', `${item.id}.json`))
    .filter((path) => deps.exists(path))
    .map((path) => (JSON.parse(deps.readFile(path)) as RawResult).rulesGroups ?? null)
  savedRulesGroups(flag, saved)
}
