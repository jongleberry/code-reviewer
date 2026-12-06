import { addUsage, type Usage } from '../benchmark/usage.mts'
import type { SkippedPillar } from '../finding.mts'
import { entry, type Asked, type FollowUpEntry } from './follow-up-ask.mts'
import type { FollowUpAnswer, FollowUpQuestion, FollowUpState } from './follow-up-prompt.mts'

/** What the rounds loop needs of a verifier call: the questions it asked, and what it cost. */
export type RoundCall = { followUps?: FollowUpQuestion[]; usage: Usage }

export type RoundsRan<Call extends RoundCall> = {
  /** The last verifier call, with its own usage. */
  output: Call
  /** Every verifier call's cost, summed. */
  verifier: Usage
  rounds: number
  entries: FollowUpEntry[]
  /** Every answer, in the order the questions were asked. */
  answers: FollowUpAnswer[]
  /** What the subagents cost, failed runs included; null when none ran. */
  spent: Usage | null
  skipped: SkippedPillar[]
}

/**
 * The follow-up rounds of the verifier, shared by a full review and the benchmark. `verify` makes
 * one verifier call given what that call is told about follow-ups (it returns `followUps` only when
 * the state is open); `ask` runs one question in a fresh subagent. The first call is open, and so
 * is each later one while a round remains. `settled` runs after each round's questions, before the
 * verifier is called again.
 */
export async function runFollowUpRounds<Call extends RoundCall>(
  limit: number,
  verify: (state: FollowUpState) => Promise<Call>,
  ask: (question: FollowUpQuestion, at: { round: number; index: number }) => Promise<Asked>,
  settled: () => void,
): Promise<RoundsRan<Call>> {
  const answers: FollowUpAnswer[] = []
  const entries: FollowUpEntry[] = []
  const skipped: SkippedPillar[] = []
  let spent: Usage | null = null
  let output = await verify({ open: true, answers: [...answers] })
  let verifier: Usage = output.usage
  let rounds = 0
  // Every call made while a round remains was open, and carries the list; the last one is never read.
  const questionsOf = (from: Call) => from.followUps as FollowUpQuestion[]
  for (let round = 1; round <= limit && questionsOf(output).length > 0; round += 1) {
    rounds = round
    const asked = await Promise.all(
      questionsOf(output).map((question, index) => ask(question, { round, index })),
    )
    // A ceiling stop during the round would otherwise read as failed subagents.
    settled()
    for (const result of asked) {
      answers.push(result.answer)
      entries.push(entry(result))
      spent = addUsage(spent, result.usage)
      if (result.skipped !== undefined) skipped.push(result.skipped)
    }
    output = await verify({ open: round < limit, answers: [...answers] })
    verifier = addUsage(verifier, output.usage) as Usage
  }
  return { output, verifier, rounds, entries, answers, spent, skipped }
}
