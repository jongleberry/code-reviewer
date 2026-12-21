import { addUsage, type Usage } from '../benchmark/usage.mts'
import { joinedCommands } from './pillar-output.mts'
import type { PillarResult } from './types.mts'

/** Every call's timeout or missing answer, so one subagent failing is not lost behind an answered one. */
export const gaps = (
  runs: readonly PillarResult[],
): Pick<PillarResult, 'timedOut' | 'noAnswer'> => {
  const timedOut = runs.flatMap((run) => run.timedOut ?? [])
  const noAnswer = runs.flatMap((run) => run.noAnswer ?? [])
  return {
    ...(timedOut.length === 0 ? {} : { timedOut }),
    ...(noAnswer.length === 0 ? {} : { noAnswer }),
  }
}

/**
 * The coverage subagents' results as one pillar result: the answered runs' findings, reads and
 * commands, their usage summed, and every run's failed attempts.
 */
export function mergeCoverageRuns(runs: readonly PillarResult[]): PillarResult {
  const answered = runs.filter((run) => run.error === undefined)
  // The first answered run's model and harness, or the first run's failure when none answered.
  const lead = answered[0] ?? (runs[0] as PillarResult)
  const union = (key: 'skills' | 'reads' | 'searches') => [
    ...new Set(answered.flatMap((run) => run[key] as string[])),
  ]
  return {
    ...lead,
    skills: union('skills'),
    reads: union('reads'),
    searches: union('searches'),
    ...joinedCommands(answered),
    findings: answered.flatMap((run) => run.findings),
    friction: answered.flatMap((run) => run.friction ?? []),
    usage: answered.reduce<Usage | null>((total, run) => addUsage(total, run.usage), null),
    failedAttempts: runs.flatMap((run) => run.failedAttempts),
    ...gaps(runs),
  }
}
