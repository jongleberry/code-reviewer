import type { Usage } from '../benchmark/usage.mts'
import type { SkippedPillar } from '../finding.mts'
import { FRICTION_MAX_PER_STEP, type Friction } from '../friction.mts'
import { throwIfStopped } from '../step-watch.mts'
import { ask, type FollowUpEntry, type FollowUpStep } from './follow-up-ask.mts'
import { runFollowUpRounds } from './follow-up-rounds.mts'
import { runReviewVerifier } from './verify-run.mts'
import type { VerifierInput } from './verify.mts'

/** What `report.json` says of the follow-up rounds of a full review. */
export type FollowUpReport = {
  /** The most rounds the settings allow; 0 means they are switched off. */
  limit: number
  /** Rounds that ran: each sent at least one question to a subagent. */
  rounds: number
  questions: FollowUpEntry[]
  /** What the subagents cost, failed runs included; the verifier's extra calls count under the verifier. */
  costUsd: number | null
  /** costUsd covers only the entries with a known price. */
  partialCost?: true
  usage: Usage | null
}

type VerifierOptions = Parameters<typeof runReviewVerifier>[1]

/** A question with no known cost beside one with a known cost leaves the total partial. */
const spent = (entries: readonly FollowUpEntry[]) => {
  const total = entries.reduce<number | null>(
    (sum, one) => (one.costUsd === null ? sum : (sum ?? 0) + one.costUsd),
    null,
  )
  const partial = entries.some((one) => one.partialCost || one.costUsd === null)
  return { costUsd: total, ...(total !== null && partial && { partialCost: true as const }) }
}

/**
 * The verifier, and up to `step.rounds` further calls to it. When a run returns `followUps`, code
 * (never the model) sends each question to a fresh subagent, at most `FOLLOW_UPS_PER_ROUND` of them,
 * and runs the verifier again with the answers (`runFollowUpRounds`, which the benchmark shares).
 * The last call is not offered `followUps`, so what the answers did not settle reaches the author
 * as a question. A subagent that fails costs only its answer: it is listed under `skipped` and the
 * verifier is told it has none. The returned output is the last call's, with every call's cost.
 */
export async function verifyWithFollowUps(
  input: VerifierInput,
  options: VerifierOptions,
  step: FollowUpStep,
): Promise<{
  output: Awaited<ReturnType<typeof runReviewVerifier>>
  report: FollowUpReport | undefined
  skipped: SkippedPillar[]
}> {
  const limit = options.mode === 'full' ? step.rounds : 0
  if (limit === 0) {
    const output = await runReviewVerifier(input, options)
    return {
      output,
      report:
        options.mode === 'full'
          ? { limit, rounds: 0, questions: [], costUsd: null, usage: null }
          : undefined,
      skipped: [],
    }
  }
  // The last call's output is the review's, so what the earlier calls reported is kept apart.
  const friction: Friction[] = []
  let previous: VerifierOptions['previous']
  const ran = await runFollowUpRounds(
    limit,
    async (followUps) => {
      const called = await runReviewVerifier({ ...input, followUps }, { ...options, previous })
      previous = called.ran
      friction.push(...(called.friction ?? []))
      return called
    },
    (question, at) =>
      ask(question, at, {
        step,
        run: input.run,
        tree: options.tree,
        settings: options.settings,
        models: options.models,
        exec: options.exec,
      }),
    () => throwIfStopped(options.models?.watch),
  )
  return {
    output: {
      ...ran.output,
      usage: ran.verifier,
      ...(friction.length === 0 ? {} : { friction: friction.slice(0, FRICTION_MAX_PER_STEP) }),
    },
    report: {
      limit,
      rounds: ran.rounds,
      questions: ran.entries,
      ...spent(ran.entries),
      usage: ran.spent,
    },
    skipped: ran.skipped,
  }
}
