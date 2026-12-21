import { isObject } from '../../harness/json.mts'
import type { HarnessResult } from '../../harness/types.mts'
import { ReviewError, parseReviewInput, type Finding } from '../finding.mts'
import { checkedFriction, checkedUnfinished, type Friction } from '../friction.mts'
import { type Pillar } from '../pillar-name.mts'
import type { Usage } from '../benchmark/usage.mts'

export type PillarOutput = {
  findings: Finding[]
  /** What the run reported about the reviewer itself; empty is the normal case. */
  friction: Friction[]
  /** Why the run says it did not review every changed patch assigned to it; absent when it says it did, and when it says nothing. */
  unfinished?: string
  skills: string[]
  reads: string[]
  searches: string[]
  /** The shell commands the run made, from an adapter that records them (Codex); absent otherwise. */
  commands?: string[]
  /** UTF-8 byte lengths of Codex aggregated_output, in commands order. */
  commandOutputBytes?: number[]
  /** Whether each logged command output contained the Codex elision marker. */
  commandOutputCutMarker?: boolean[]
  usage: Usage
}

/** Reads a pillar run: its findings tagged with the pillar, the skills it loaded, the files it read and searches it made, and usage. */
export function parsePillarOutput(run: HarnessResult, pillar: Pillar): PillarOutput {
  const found = (run.structured as { findings?: unknown } | undefined)?.findings
  if (!Array.isArray(found)) {
    throw new ReviewError('Pillar run returned no structured findings.')
  }
  const findings = found.map((finding: unknown) =>
    isObject(finding) ? { ...finding, pillar } : finding,
  )
  const structured = run.structured as {
    friction?: unknown
    complete?: unknown
    incompleteReason?: unknown
  }
  const unfinished = checkedUnfinished(structured)
  return {
    findings: parseReviewInput({ findings }).findings,
    friction: checkedFriction(structured.friction),
    ...(unfinished === undefined ? {} : { unfinished }),
    skills: run.skills,
    reads: run.reads,
    searches: run.searches,
    ...joinedCommands([run]),
    usage: run.usage,
  }
}

type CommandLog = Pick<PillarOutput, 'commands' | 'commandOutputBytes' | 'commandOutputCutMarker'>

/** Every run's shell commands in run order; absent when no run's harness recorded them. */
export function joinedCommands(runs: readonly CommandLog[]): CommandLog {
  const recorded = runs.filter((run) => run.commands !== undefined)
  if (recorded.length === 0) return {}
  const commands = recorded.flatMap((run) => run.commands as string[])
  const commandOutputBytes = recorded.flatMap((run) => run.commandOutputBytes ?? [])
  const commandOutputCutMarker = recorded.flatMap((run) => run.commandOutputCutMarker ?? [])
  // A harness that records only the commands (Claude) has no output sizes to join.
  const sized = recorded.some((run) => run.commandOutputBytes !== undefined)
  return {
    commands,
    ...(sized && commandOutputBytes.length === commands.length ? { commandOutputBytes } : {}),
    ...(sized && commandOutputCutMarker.length === commands.length
      ? { commandOutputCutMarker }
      : {}),
  }
}
