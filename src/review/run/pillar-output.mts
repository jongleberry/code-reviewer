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
  reads: string[]
  searches: string[]
  /** The shell commands the run made, from an adapter that records them (Codex); absent otherwise. */
  commands?: string[]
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
  return {
    findings: parseReviewInput({ findings }).findings,
    friction: checkedFriction((run.structured as { friction?: unknown }).friction),
    skills: run.skills,
    reads: run.reads,
    searches: run.searches,
    ...(run.commands === undefined ? {} : { commands: run.commands }),
    usage: run.usage,
  }
}

/** Every run's shell commands in run order; absent when no run's harness recorded them. */
export function joinedCommands(runs: readonly { commands?: string[] | undefined }[]): {
  commands?: string[]
} {
  const lists = runs.flatMap((run) => (run.commands === undefined ? [] : [run.commands]))
  return lists.length === 0 ? {} : { commands: lists.flat() }
}
