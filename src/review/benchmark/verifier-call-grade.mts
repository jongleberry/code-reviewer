import { checkedFollowUps, type FollowUpState } from '../run/follow-up-prompt.mts'
import type { AnswerRules } from '../run/answers-prompt.mts'
import type { EvalCase } from './cases.mts'
import { gradeFollowUpOutput } from './followup-grade.mts'
import { gradeAnswers } from './verifier-answers.mts'
import type { VerifierOutput } from './verifier-run.mts'

/**
 * What one verifier call's structured output carries beyond its findings: the answers to the
 * case's notes, the verdict on each earlier finding of a follow-up case, and the follow-up
 * questions of a call that was offered a round.
 */
export function gradeCall(
  item: EvalCase,
  structured: unknown,
  count: { first: number; input: number },
  output: VerifierOutput,
  call: {
    skills: string[]
    answerRules: AnswerRules | undefined
    rounds: FollowUpState | undefined
  },
) {
  const { rounds } = call
  const followed = gradeFollowUpOutput(
    item.followUp,
    structured,
    count.first,
    output.sources,
    count.input,
  )
  const asked =
    rounds === undefined
      ? {}
      : {
          followUps: checkedFollowUps(
            (structured as { followUps?: unknown }).followUps,
            rounds.open,
          ),
        }
  if (item.answerable === undefined) return { ...followed, ...asked }
  const none = { texts: new Map<string, string>(), selected: [] }
  const raw = (structured as { answers?: unknown }).answers
  const answers = gradeAnswers(item.answerable, raw, call.answerRules ?? none, call.skills)
  return { answers, ...followed, ...asked }
}
