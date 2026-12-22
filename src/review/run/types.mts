import { INT_LIMITS } from '../rules/limits-parse.mts'
import type { StepRan } from '../../harness/runner.mts'
import type { Usage } from '../benchmark/usage.mts'
import type { Finding } from '../finding.mts'
import type { Friction } from '../friction.mts'
import type { Pillar } from '../pillar-name.mts'

/** Per-attempt cost of a pillar run that failed before it produced findings. */
export type FailedAttempt = { error: string; usage: Usage | null }

/** One pillar's outcome, saved as `pillars/<pillar>.json`. `error` is set when it never answered. */
export type PillarResult = {
  pillar: Pillar
  model: string
  skills: string[]
  /** Files the run opened and Grep or Glob patterns it ran, as the model named them; absent when it never answered, and in an older run. */
  reads?: string[]
  searches?: string[]
  /** The shell commands the step ran, from a harness that records them (Codex); absent otherwise. */
  commands?: string[]
  /** UTF-8 byte lengths of Codex aggregated_output, in commands order. */
  commandOutputBytes?: number[]
  /** Whether each logged command output contained the Codex elision marker. */
  commandOutputCutMarker?: boolean[]
  findings: Finding[]
  /** What the run reported about the reviewer itself; absent when nothing, the normal case. */
  friction?: Friction[]
  usage: Usage | null
  error?: string
  failedAttempts: FailedAttempt[]
  /** One line for each call of this result that ended on a harness timeout; a merged result keeps every call's. Absent when none did, and when a retry recovered. */
  timedOut?: string[]
  /** One line for each call of this result that never answered for another reason; merged like `timedOut`. */
  noAnswer?: string[]
  /** One line for each probably cut result whose review input was not read again (`HarnessResult.cutInput`); merged like `timedOut`. */
  cutInput?: string[]
  /** The harness and model that ran the step and what it waited on rate limits; absent in an older run. */
  ran?: StepRan
}

/** What the skill-selection call decided, saved as `skills.json`. */
export type SkillChoice = {
  sqlEffort?: 'high' | 'keep' | 'unknown'
  selected: string[]
  /** Targeted checks (built in, or `<plugin>:<skill>:<name>`) selected for the focus step; absent when no targets were offered. */
  targets?: string[]
  /** Check declarations in rule skills that were skipped, each with the file and the reason; absent when none. */
  ignoredTargets?: string[]
  /** How many rule skills were offered. */
  available: number
  error?: string
  usage: Usage | null
  ran?: StepRan
}

/** Wall-clock limits for model calls, in milliseconds. */
export const SELECT_TIMEOUT_MS = INT_LIMITS.selectTimeoutSeconds.default * 1000
export const RUN_TIMEOUT_MS = INT_LIMITS.runTimeoutSeconds.default * 1000
export const CONTEXT_DEADLINE_MS = INT_LIMITS.contextDeadlineSeconds.default * 1000
export const REVIEW_MAX_TURNS = 40
