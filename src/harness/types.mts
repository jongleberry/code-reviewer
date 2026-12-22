import type { Exec } from '../review/benchmark/exec.mts'
import type { Usage } from '../review/benchmark/usage.mts'
import type { Mode } from '../review/mode.mts'

/** What a headless step may do. Each harness maps these onto its own tool grants and flags. */
export type Capabilities = {
  /** Read files and search them: read, grep, glob. */
  files: boolean
  /** Load installed rule skills. */
  skills: boolean
  /** Hand lookups to a cheap read-only subagent. */
  explorer: boolean
  /** A read-only, network-disabled sandbox may substitute for enforcement of these prefixes. */
  readOnlyShell?: boolean
  /** Requested command prefixes. Empty means no shell grant. */
  shell: readonly string[]
  /** Hosts the step may fetch web pages from, and nothing else; empty means no web access. */
  web: readonly string[]
}

/** The depth of reasoning a step asks for. */
export type RunEffort = 'low' | 'medium'

/** Every level a benchmark may request of the pillar agent (`max` is not allowed); a review uses only `RunEffort`. */
export const BENCH_EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const
export type BenchEffort = (typeof BENCH_EFFORTS)[number]

/** The effort for a plan's mode. The plan's own `effort` is separate. */
export const EFFORT: Record<Exclude<Mode, 'skip' | 'approve'>, RunEffort> = {
  light: 'low',
  full: 'medium',
}

export type RuleSkillFile = { name: string; file: string }

/** One headless step: a prompt answered with JSON under a set of capabilities. */
export type HarnessRun = {
  stagedSkills?: ReadonlyMap<string, string>
  prompt: string
  /** Staged reference data shared by review pillars and the verifier. */
  contextFile?: string | undefined
  /** Only the rules pillar needs verbatim repository instructions and selected skills. */
  rules?: {
    out: string
    repositoryRulesIncomplete?: true | undefined
    skills: readonly RuleSkillFile[]
    selected: number
  }
  /**
   * Text every step of a review shares, such as the pillar contract. Claude gets it as an appended
   * system prompt, which its prompt cache keeps apart from the user turn, so steps whose prompts
   * differ still reuse it. A harness that cannot take one gets it ahead of `prompt`.
   */
  system?: string
  /** Names the step in errors, such as "Pillar run". */
  label: string
  model: string
  maxTurns: number
  /** The JSON the step must return. */
  schema: object
  can: Capabilities
  cwd?: string
  timeoutMs?: number
  /**
   * Kill the step as a timeout does when its process writes nothing for this long. Only an adapter
   * whose argv makes the CLI stream progress passes it on (Claude with `transcript`, Codex).
   */
  stallTimeoutMs?: number
  codexFullStallTimeoutMs?: number
  /** Kill a Codex step as stalled when it prints nothing this long after a completed command. */
  codexCommandIdleMs?: number
  /** Added to this process's environment for the step only. */
  env?: Record<string, string>
  effort?: BenchEffort
  /** Directories outside `cwd` the step may read. */
  addDirs?: readonly string[]
  /** The `pluginSettings` object limiting the step to the rule plugins; opaque to callers. */
  settings?: object
  /** Plugin directories Claude loads for this step only (`--plugin-dir`); a benchmark's `--rules-dir`. Claude only. */
  pluginDirs?: readonly string[]
  /** The machine config accepts that this candidate's harness may read outside the checkout and run directory. */
  readsOutsideCheckout?: boolean
  /**
   * Every host the review's configured references allow, whatever this step may use (`can.web`).
   * A harness that confines the network with an allowlist (agy) allows these on every step.
   */
  referenceDomains?: readonly string[]
  /** The model of the `explorer` subagent when `can.explorer`; Claude only, and `haiku` when absent. */
  explorerModel?: string
  /** Read the step's transcript, so the result lists the skills it loaded. */
  transcript?: boolean
}

export type HarnessResult = {
  readsConfined?: boolean
  killedAfterResult?: true
  truncatedReviewInput?: true
  /** One line for each result that was probably cut and held review input the run did not read again (Codex). */
  cutInput?: string[]
  /** No required rule file read was observed. */
  partialRules?: true
  /** The JSON the step returned; undefined when it returned none. */
  structured: unknown
  /** Distinct skills the step loaded; always empty without `transcript`. */
  skills: string[]
  /** Distinct files the step read, as the model named them (Codex: checkout-relative, from its shell commands); always empty without `transcript`. */
  reads: string[]
  /** Distinct Grep and Glob patterns the step ran; always empty without `transcript`. */
  searches: string[]
  /**
   * Every shell command the step ran, in order, with its exit code, for a person or a bench to read
   * what it opened; set only by an adapter whose model reads through a shell (Codex), with `transcript`.
   */
  commands?: string[]
  /** UTF-8 byte lengths of Codex aggregated_output, in commands order. */
  commandOutputBytes?: number[]
  /** Whether each logged command output contained the Codex elision marker. */
  commandOutputCutMarker?: boolean[]
  usage: Usage
  /** The usage the step itself reported at its end; null when it reported none. A step that rejects the answer records this. */
  reportedUsage: Usage | null
}

/** One harness and the model it runs; a step tries its candidates in order. */
export type Candidate = {
  harness: string
  model: string
  readsOutsideCheckout?: true
}

/** When a usage limit resets: the text the CLI printed, and the instant it names when that can be told. */
export type UsageLimitReset = { resetText?: string; resetsAt?: string }

/**
 * Why a run failed, as far as the harness can tell. `rate_limited` and `overloaded` are worth
 * waiting out; `usage_limit` (a weekly or session allowance, and when it resets) and `auth` are
 * worth a different harness at once; anything not recognized is `other` and is
 * never retried.
 */
export type FailureClass =
  | { kind: 'rate_limited'; retryAfterSeconds?: number }
  | { kind: 'overloaded' }
  | { kind: 'usage_limit'; reset: UsageLimitReset }
  | { kind: 'auth' }
  | { kind: 'other' }

export type Harness = {
  /** This adapter runs without network lookups even when references are configured. */
  offline?: true
  /** The offline read-only shell remains available on no-tools steps and cannot enforce prefixes. */
  sandboxedShell?: true
  /** Runs restricted steps with no shell grant and reports tool limits as best effort. */
  readToolsOnly?: true
  name: string
  /** A transcript step's `HarnessResult.reads` lists the files it read; absent when the adapter records none. */
  recordsReads?: true
  /** The adapter passes `HarnessRun.system` as a system prompt; absent when it takes it ahead of the prompt. */
  takesSystem?: true
  /** Rejects with whatever `exec` rejects with, and when the output holds no JSON. */
  run(request: HarnessRun, exec: Exec): Promise<HarnessResult>
  /** Throws a `HarnessRefusal` when the request asks for what the adapter cannot confine; absent when it refuses nothing. */
  assertCan?(request: HarnessRun): void
  /** The message and usage to record for a step that rejected, keeping what a failed run still reported. */
  describeFailure(error: unknown): { message: string; usage: Usage | null }
  /** Classifies what `run` rejected with; `other` when the shape is not one the harness knows. */
  classifyFailure(error: unknown): FailureClass
}

/** Reads and searches files only. */
export const READ_ONLY: Capabilities = {
  files: true,
  skills: false,
  explorer: false,
  shell: [],
  web: [],
}

/** No tools at all. */
export const NO_TOOLS: Capabilities = { ...READ_ONLY, files: false }
