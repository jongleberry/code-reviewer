import { ExecError, StallError, type Exec } from '../review/benchmark/exec.mts'
import { addUsage, type Usage } from '../review/benchmark/usage.mts'
import { harness as claude } from './claude.mts'
import { harnessFailureKind, type HarnessFailureKind } from './failure-kind.mts'
import { HungCommandsError } from './codex-hung.mts'
import { pricedResult, priceUsage, type Prices } from './pricing.mts'
import { forAdapter, recordSkillReads } from './for-adapter.mts'
import { HarnessRefusal } from './refusal.mts'
import { harnessNamed } from './registry.mts'
import { stepCandidates, skippedCandidate, type SkippedCandidate } from './skipped.mts'
import type { Candidate, Harness, HarnessResult, HarnessRun, UsageLimitReset } from './types.mts'
import { resetOf } from './usage-limit.mts'
export type { SkippedCandidate }

/** Which harness and model ran a step, and how long it waited out rate limits first. */
export type StepRan = Pick<
  HarnessResult,
  'readsConfined' | 'killedAfterResult' | 'truncatedReviewInput' | 'partialRules'
> & {
  harness: string
  model: string
  waitedMs: number
  toolsUnenforced?: true
  webOmitted?: true
  shellPrefixesUnenforced?: true
  /** Candidates skipped in configuration order, including trailing opt-outs on failure. */
  skipped?: SkippedCandidate[]
  /** Set only on a failed step whose failure is the harness's; `usageLimit` then says when it resets. */
  failure?: HarnessFailureKind
  usageLimit?: UsageLimitReset
  /** Set on a failed step when any candidate's shell commands hung, whatever failed last. */
  hungCommands?: string
}

/** What a step does around its model calls; tests inject `sleep` and `now`. */
export type StepRuntime = {
  prices?: Prices | undefined
  /** Shared only across attempts of a single pillar or evidence step. */
  stalls?: Set<Candidate>
  /** Total time one call may spend waiting on rate limits and overload, across its candidates. */
  maxWaitSeconds: number
  sleep: (ms: number) => Promise<void>
  now: () => number
  /** Told before each wait on a rate limit or overload: how long, on which candidate, and why. */
  onWait?: (ms: number, on: StepRan, why: string) => void
}

export const DEFAULT_MAX_WAIT_SECONDS = 600
const BACKOFF_BASE_MS = 5_000
const BACKOFF_CAP_MS = 60_000

export const realRuntime = (maxWaitSeconds = DEFAULT_MAX_WAIT_SECONDS): StepRuntime => ({
  maxWaitSeconds,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: Date.now,
})

/** A failed step: the last candidate's failure, described, with what ran and how long it waited. */
export class StepFailure extends Error {
  readonly ran: StepRan
  readonly usage: Usage | null

  constructor(message: string, usage: Usage | null, ran: StepRan, cause: unknown) {
    super(message, { cause })
    this.usage = usage
    this.ran = ran
  }
}

/** Every candidate stalled or hit its usage limit. */
export class ExhaustedStepFailure extends StepFailure {}

/** The message and usage to record for a failed step, whichever harness ran it. */
export function describeStepFailure(error: unknown): {
  message: string
  usage: Usage | null
  ran?: StepRan
} {
  if (error instanceof StepFailure) {
    return { message: error.message, usage: error.usage, ran: error.ran }
  }
  return claude.describeFailure(error)
}

/** Optional shell commands and the prompt section that explains them; a harness that refuses the shell grant gets neither. */
export type StepAnalysis = { commands: readonly string[]; section: string; readOnlyShell?: boolean }

export type StepRequest = Omit<HarnessRun, 'model'> & {
  analysis?: StepAnalysis | undefined
  offlinePrompt?: () => string
  withoutSkillTool?: string
}

/** A step's result: `usage` counts every attempt, `failedUsage` only the ones that failed. */
export type StepRun = HarnessResult & { ran: StepRan; failedUsage: Usage | null }

/** Stalls move straight to the next candidate. Rate limits and overload share a wait budget across candidates. */
export async function runStep(
  request: StepRequest,
  candidates: readonly Candidate[],
  exec: Exec,
  runtime: StepRuntime = realRuntime(),
): Promise<StepRun> {
  let exhausted = true
  let waitedMs = 0
  let failedUsage: Usage | null = null
  const skipped: SkippedCandidate[] = []
  let hung: string | undefined
  const budgetMs = runtime.maxWaitSeconds * 1000
  for (const { candidate, last, optOut, before, after } of stepCandidates(
    candidates,
    request.can.files,
  )) {
    skipped.push(...before)
    const adapter = harnessNamed(candidate.harness) as Harness
    for (let backoffs = 0; ;) {
      const ran: StepRan = {
        harness: candidate.harness,
        model: candidate.model,
        waitedMs,
        ...(skipped.length > 0 ? { skipped: [...skipped] } : {}),
      }
      try {
        if (optOut) throw new HarnessRefusal(optOut.why)
        const prepared = forAdapter(request, adapter, candidate)
        const bestEffort = adapter.sandboxedShell || adapter.readToolsOnly
        if (bestEffort && !prepared.can.files) ran.toolsUnenforced = true
        if (request.can.web.length > 0 && adapter.offline) ran.webOmitted = true
        if (bestEffort && prepared.can.shell.length > 0) ran.shellPrefixesUnenforced = true
        const result = await adapter.run(prepared, exec)
        recordSkillReads(prepared, adapter, result)
        return pricedResult(result, ran, failedUsage, runtime.prices)
      } catch (error) {
        const { message: detail, usage } = adapter.describeFailure(error)
        if (usage) {
          failedUsage = addUsage(failedUsage, priceUsage(usage, candidate.model, runtime.prices))
        }
        if (error instanceof HungCommandsError) hung = error.message
        const stalled = error instanceof StallError
        if (stalled) runtime.stalls?.add(candidate)
        // Partial output from a killed process can mention an unrelated API error.
        const failure = stalled ? { kind: 'other' as const } : adapter.classifyFailure(error)
        const wait =
          failure.kind === 'rate_limited' && failure.retryAfterSeconds !== undefined
            ? failure.retryAfterSeconds * 1000
            : Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** backoffs)
        const waits = failure.kind === 'rate_limited' || failure.kind === 'overloaded'
        if (waits && waitedMs + wait <= budgetMs) {
          backoffs += 1
          runtime.onWait?.(wait, ran, failure.kind === 'rate_limited' ? 'a rate limit' : 'overload')
          const started = runtime.now()
          await runtime.sleep(wait)
          waitedMs += runtime.now() - started
          continue
        }
        const kind = stalled ? 'timeout' : harnessFailureKind(error, failure)
        if (!stalled && kind !== 'usage_limit') exhausted = false
        const moveOn =
          waits || failure.kind === 'auth' || error instanceof HarnessRefusal || kind !== undefined
        if (error instanceof HarnessRefusal) {
          delete ran.toolsUnenforced
          delete ran.webOmitted
          delete ran.shellPrefixesUnenforced
        }
        // A failed command can quote local files in both its arguments and its output.
        const exit =
          error instanceof ExecError && typeof error.code === 'number' ? `, exit ${error.code}` : ''
        const message = ran.toolsUnenforced
          ? `${ran.harness} failed (${kind ?? failure.kind}${exit})`
          : detail
        if (!moveOn || last) {
          if (after.length) ran.skipped = [...skipped, ...after]
          const Failure = exhausted ? ExhaustedStepFailure : StepFailure
          if (hung !== undefined) ran.hungCommands = hung
          throw new Failure(
            message,
            failedUsage,
            kind === undefined ? ran : { ...ran, failure: kind, ...resetOf(failure) },
            error,
          )
        }
        const skip = skippedCandidate(ran, error, failure, waits, kind)
        if (ran.toolsUnenforced) skip.why = message
        skipped.push(skip)
        break
      }
    }
  }
  throw new Error('A step needs at least one model candidate.')
}

/** Benchmarks use the requested model on one harness with the default wait budget and no fallback. */
export function runFixedModel(
  request: HarnessRun,
  exec: Exec,
  on: { harness: string; readsOutsideCheckout?: true } = { harness: claude.name },
): Promise<HarnessResult> {
  const { model, ...rest } = request
  return runStep(rest, [{ ...on, model }], exec)
}
