import { join } from 'node:path'

import type { Finding } from '../finding.mts'
import type { AnswerRules } from '../run/answers-prompt.mts'
import { ask } from '../run/follow-up-ask.mts'
import type { FollowUpAnswer } from '../run/follow-up-prompt.mts'
import { runFollowUpRounds } from '../run/follow-up-rounds.mts'
import { gradeRounds, plantedKept, type RoundsGrade } from './follow-up-rounds-grade.mts'
import type { EvalCase } from './cases.mts'
import type { Exec } from './exec.mts'
import { hasRulesIndex } from './snapshot.mts'
import { CONTEXT_DIR } from './snapshot-context.mts'
import type { Usage } from './usage.mts'
import type { VerifierInput, VerifierRun } from './verifier-input.mts'
import { runVerifier } from './verifier-run.mts'

/** What a run with follow-up rounds saves on its raw result, next to the final output. */
export type RoundsRecord = {
  /** The most rounds offered. */
  limit: number
  /** Rounds that ran: each sent at least one question to a subagent. */
  ran: number
  /** Every question with its answer, or the error that left it without one. */
  answers: FollowUpAnswer[]
  /** What the subagents cost, failed runs included; null when none ran. */
  subagents: Usage | null
}

type Ran = Awaited<ReturnType<typeof runVerifier>>

/**
 * `runVerifier` with the follow-up rounds of a live review. The verifier is offered `followUps`
 * and answered through `runFollowUpRounds`, the loop `verifyWithFollowUps` runs; each question
 * goes to the real `ask` in the case's snapshot, and the verifier is called again with the real
 * `followUpLines` block. The returned usage is the verifier's calls only; the subagents' cost is
 * under `rounds.subagents`.
 */
async function runWithRounds(
  item: EvalCase,
  dir: string,
  findings: readonly Finding[],
  run: VerifierRun,
  limit: number,
  exec: Exec,
  citable: AnswerRules | undefined,
): Promise<{ done: Omit<Ran, 'followUps'>; rounds: RoundsRecord }> {
  const ran = await runFollowUpRounds(
    limit,
    (state) => runVerifier(item, dir, findings, run, exec, citable, state),
    (question, at) =>
      ask(question, at, {
        step: { rounds: limit, readPrompt: () => run.followUpPrompt as string },
        run: { out: join(dir, CONTEXT_DIR), sinceSha: null, hasRules: hasRulesIndex(dir) },
        tree: dir,
        settings: run.settings,
        models: undefined,
        exec,
      }),
    () => undefined,
  )
  // The last call's questions were taken by the loop; its other results stand for the case.
  const { followUps: _asked, ...last } = ran.output
  return {
    done: { ...last, usage: ran.verifier },
    rounds: { limit, ran: ran.rounds, answers: ran.answers, subagents: ran.spent },
  }
}

/**
 * Runs the verifier on one case: once as `bench-verifier` always has when `limit` is 0, or with
 * the follow-up rounds when it is above 0. A case that declares a `roundsCheck` is graded either
 * way, so the control arm reports the planted finding's outcome too.
 */
export async function runVerifierCase(
  item: EvalCase,
  dir: string,
  input: VerifierInput,
  run: VerifierRun,
  limit: number,
  exec: Exec,
  citable: AnswerRules | undefined,
): Promise<Ran & { rounds?: RoundsRecord; roundsGrade?: RoundsGrade }> {
  const withRounds =
    limit === 0
      ? undefined
      : await runWithRounds(item, dir, input.findings, run, limit, exec, citable)
  const done =
    withRounds?.done ?? (await runVerifier(item, dir, input.findings, run, exec, citable))
  const rounds = withRounds?.rounds
  const roundsGrade =
    item.roundsCheck === undefined
      ? undefined
      : gradeRounds(item.roundsCheck, limit, rounds?.answers ?? [], (finding) =>
          plantedKept(input, done.output, finding),
        )
  const { output, usage, answers, followUp } = done
  return {
    output,
    usage,
    ...(answers === undefined ? {} : { answers }),
    ...(followUp === undefined ? {} : { followUp }),
    ...(rounds === undefined ? {} : { rounds }),
    ...(roundsGrade === undefined ? {} : { roundsGrade }),
  }
}
