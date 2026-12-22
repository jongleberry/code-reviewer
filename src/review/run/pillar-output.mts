import { isObject } from '../../harness/json.mts'
import type { HarnessResult } from '../../harness/types.mts'
import { ReviewError, parseReviewInput, type Finding } from '../finding.mts'
import { checkedFriction, type Friction } from '../friction.mts'
import { type Pillar } from '../pillar-name.mts'
import type { Usage } from '../benchmark/usage.mts'

export type PillarOutput = {
  findings: Finding[]
  /** What the run reported about the reviewer itself; empty is the normal case. */
  friction: Friction[]
  skills: string[]
  searches: string[]
  /** The shell commands the run made, from an adapter that records them (Codex); absent otherwise. */
  commands?: string[]
  /** UTF-8 byte lengths of Codex aggregated_output, in commands order. */
  commandOutputBytes?: number[]
  cutInput?: string[]
  usage: Usage
}

/** Reads a pillar run: its findings tagged with the pillar, the skills it loaded, the searches it made, and usage. */
export function parsePillarOutput(run: HarnessResult, pillar: Pillar): PillarOutput {
  const found = (run.structured as { findings?: unknown } | undefined)?.findings
  if (!Array.isArray(found)) {
    throw new ReviewError('Pillar run returned no structured findings.')
  }
  const findings = found.map((finding: unknown) =>
    isObject(finding) ? { ...finding, pillar } : finding,
  )
  return {
    findings: parseReviewInput({ findings }).findings,
    friction: checkedFriction((run.structured as { friction?: unknown }).friction),
    skills: run.skills,
    searches: run.searches,
    ...joinedCommands([run]),
    ...(run.cutInput === undefined ? {} : { cutInput: run.cutInput }),
    usage: run.usage,
  }
}

type CommandLog = Pick<PillarOutput, 'commands' | 'commandOutputBytes'>

/** Every run's shell commands in run order; absent when no run's harness recorded them. */
export function joinedCommands(runs: readonly CommandLog[]): CommandLog {
  const recorded = runs.filter((run) => run.commands !== undefined)
  if (recorded.length === 0) return {}
  const commands = recorded.flatMap((run) => run.commands as string[])
  const commandOutputBytes = recorded.flatMap((run) => run.commandOutputBytes ?? [])
  // A harness that records only the commands (Claude) has no output sizes to join.
  const sized = recorded.some((run) => run.commandOutputBytes !== undefined)
  return {
    commands,
    ...(sized && commandOutputBytes.length === commands.length ? { commandOutputBytes } : {}),
  }
}
