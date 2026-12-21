import { addUsage } from '../benchmark/usage.mts'
import type { ReviewedFile } from './coverage-files.mts'
import { mergeCoverageRuns } from './coverage-merge.mts'
import type { PillarResult } from './types.mts'

export const unique = (paths: Iterable<string>): string[] => [...new Set(paths)]

export const pathsOf = (files: readonly ReviewedFile[]): string[] => files.map((file) => file.path)

/**
 * The most subagents each pillar gets: every pillar one before any gets a second, so a cut-off
 * pillar is not starved by another that needs many. A pillar never gets more than its files need.
 */
export function allocate(needs: ReadonlyMap<string, number>, cap: number): Map<string, number> {
  const given = new Map([...needs.keys()].map((pillar) => [pillar, 0]))
  let left = cap
  for (let round = 1; left > 0 && round <= Math.max(0, ...needs.values()); round += 1) {
    for (const [pillar, need] of needs) {
      if (left > 0 && need >= round) {
        given.set(pillar, round)
        left -= 1
      }
    }
  }
  return given
}

/**
 * A pillar's result with its completion runs joined: their findings, reads, usage and failed
 * attempts. When the runs finished the pillar (`done`), a pillar that never answered is no longer
 * an error. Its friction and timeouts stay, which is how the report knows it was cut off.
 */
export function joinCompletion(
  original: PillarResult,
  runs: readonly PillarResult[],
  done: boolean,
): PillarResult {
  const answer = mergeCoverageRuns(runs)
  const { error: _error, ...errorless } = original
  const base =
    done && original.error !== undefined ? { ...errorless, model: answer.model } : original
  return {
    ...base,
    findings: [...original.findings, ...answer.findings],
    reads: unique([...(original.reads ?? []), ...(answer.reads as string[])]),
    searches: unique([...(original.searches ?? []), ...(answer.searches as string[])]),
    usage: addUsage(original.usage, answer.usage),
    failedAttempts: [...original.failedAttempts, ...answer.failedAttempts],
  }
}
