import { dirname } from 'node:path'

import { ReviewError } from '../finding.mts'
import type { RoundsCheck } from './follow-up-rounds-check.mts'
import { benchTargets } from './bench-targets.mts'
import type { BenchDeps } from './cli.mts'
import { parseEvalCases, type EvalCase } from './cases.mts'
import { countSavedFindings, type InputDeps } from './verifier-input.mts'

/**
 * Stops on a `roundsCheck` that names a planted finding the case does not have: such a finding
 * would read as `dropped` and pass an expected `dropped` for something the verifier never saw.
 */
export function assertRoundsFindings(
  item: { id: string; roundsCheck?: RoundsCheck },
  planted: number,
): void {
  const { outcome, outcomes } = item.roundsCheck ?? {}
  const named = outcomes?.map((one) => one.finding) ?? (outcome === undefined ? [] : [0])
  const missing = named.find((finding) => finding >= planted)
  if (missing !== undefined)
    throw new ReviewError(
      `${item.id}: roundsCheck names planted finding ${missing}, but the planted findings file has ${planted}.`,
    )
}

/**
 * A configuration problem: stops the command before any model call, scoring included, when a
 * case's `roundsCheck` names a planted finding its saved pillar findings do not hold. A case with
 * no saved findings is skipped by the run, so it is not checked.
 */
function assertCasesRoundsFindings(
  cases: readonly EvalCase[],
  findingsFrom: string,
  deps: InputDeps,
): void {
  for (const item of cases) {
    const saved =
      item.roundsCheck === undefined ? undefined : countSavedFindings(item, findingsFrom, deps)
    if (saved !== undefined) assertRoundsFindings(item, saved)
  }
}

/**
 * The cases of a `bench-verifier` run, from the cases file and the `--case` ids (all when none),
 * checked against the saved findings before anything runs. Pass `findingsFrom` undefined to skip
 * the check: a `--score-only` run grades the verifier input each saved result holds, which
 * `regradeRounds` checks, not the pillar findings as they are now.
 */
export async function loadCheckedCases(
  casesPath: string,
  ids: ReadonlySet<string>,
  findingsFrom: string | undefined,
  deps: InputDeps & Pick<BenchDeps, 'exec' | 'log' | 'readFile'>,
): Promise<EvalCase[]> {
  const cases = parseEvalCases(
    JSON.parse(deps.readFile(casesPath)) as unknown,
    dirname(casesPath),
    await benchTargets(deps),
  ).filter((item) => ids.size === 0 || ids.has(item.id))
  if (findingsFrom !== undefined) assertCasesRoundsFindings(cases, findingsFrom, deps)
  return cases
}
