import { addUsage, type Usage } from '../benchmark/usage.mts'
import type { SkippedPillar } from '../finding.mts'
import { throwIfStopped } from '../step-watch.mts'
import { ask, entry, type FollowUpEntry, type FollowUpStep } from './follow-up-ask.mts'
import type { FollowUpAnswer, FollowUpQuestion } from './follow-up-prompt.mts'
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
  usage: Usage | null
}

type VerifierOptions = Parameters<typeof runReviewVerifier>[1]

const sum = (values: ReadonlyArray<number | null>): number | null =>
  values.reduce<number | null>(
    (total, value) => (value === null ? total : (total ?? 0) + value),
    null,
  )

/**
 * The verifier, and up to `step.rounds` further calls to it. When a run returns `followUps`, code
 * (never the model) sends each question to a fresh subagent, at most `FOLLOW_UPS_PER_ROUND` of them,
 * and runs the verifier again with the answers. The last call is not offered `followUps`, so what
 * the answers did not settle reaches the author as a question. A subagent that fails costs only its
 * answer: it is listed under `skipped` and the verifier is told it has none. The returned output is
 * the last call's, with every call's cost.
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
  const answers: FollowUpAnswer[] = []
  const entries: FollowUpEntry[] = []
  const skipped: SkippedPillar[] = []
  let spent: Usage | null = null
  let output = await runReviewVerifier({ ...input, followUps: { open: true, answers } }, options)
  let verifier: Usage = output.usage
  let rounds = 0
  // Every call made while a round remains was open, and carries the list; the last one is never read.
  const questionsOf = (from: typeof output) => from.followUps as FollowUpQuestion[]
  for (let round = 1; round <= limit && questionsOf(output).length > 0; round += 1) {
    rounds = round
    const asked = await Promise.all(
      questionsOf(output).map((question, index) =>
        ask(
          question,
          { round, index },
          {
            step,
            run: input.run,
            tree: options.tree,
            settings: options.settings,
            models: options.models,
            exec: options.exec,
          },
        ),
      ),
    )
    // A ceiling stop during the round would otherwise read as failed subagents.
    throwIfStopped(options.models?.watch)
    for (const result of asked) {
      answers.push(result.answer)
      entries.push(entry(result))
      spent = addUsage(spent, result.usage)
      if (result.skipped !== undefined) skipped.push(result.skipped)
    }
    output = await runReviewVerifier(
      { ...input, followUps: { open: round < limit, answers: [...answers] } },
      options,
    )
    verifier = addUsage(verifier, output.usage) as Usage
  }
  return {
    output: { ...output, usage: verifier },
    report: {
      limit,
      rounds,
      questions: entries,
      costUsd: sum(entries.map((one) => one.costUsd)),
      usage: spent,
    },
    skipped,
  }
}
