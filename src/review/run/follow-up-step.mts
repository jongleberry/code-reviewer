import { describeStepFailure } from '../../harness/runner.mts'
import { EFFORT, READ_ONLY } from '../../harness/types.mts'
import type { Exec } from '../benchmark/exec.mts'
import { addUsage, type Usage } from '../benchmark/usage.mts'
import { ReviewError, type SkippedPillar } from '../finding.mts'
import { FOLLOW_UP_MAX_TURNS, FOLLOW_UP_PILLAR, FOLLOW_UP_STEP } from '../follow-ups.mts'
import { DEFAULT_STEP_MODELS, runModelStep, type StepModels } from '../models.mts'
import { throwIfStopped } from '../step-watch.mts'
import {
  buildFollowUpPrompt,
  FOLLOW_UP_OUTPUT_SCHEMA,
  type FollowUpAnswer,
  type FollowUpQuestion,
} from './follow-up-prompt.mts'
import type { RunDir } from './pillar-prompt.mts'
import { RUN_TIMEOUT_MS } from './types.mts'
import { runReviewVerifier } from './verify-run.mts'
import type { ReviewVerifierOutput, VerifierInput } from './verify.mts'

/** One question the verifier asked and what became of it, as `report.json` shows it. */
export type FollowUpEntry = {
  round: number
  question: string
  paths: string[]
  answered: boolean
  /** Why there is no answer. */
  error?: string
  costUsd: number | null
}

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

export type FollowUpStep = {
  /** The most rounds to run; 0 runs the verifier once, as a review without follow-ups does. */
  rounds: number
  /** The text of `follow-up.md`; read only when a subagent runs. */
  readPrompt(): string
}

type Asked = {
  answer: FollowUpAnswer
  usage: Usage | null
  skipped?: SkippedPillar
}

const firstLine = (text: string) => (text.split('\n')[0] as string).slice(0, 160)

/** Runs one question in a fresh subagent. It never throws, except for a ceiling stop which the caller checks for. */
async function ask(
  asked: FollowUpQuestion,
  at: { round: number; index: number },
  context: {
    step: FollowUpStep
    run: RunDir
    tree: string
    settings: object | undefined
    models: StepModels | undefined
    exec: Exec
  },
): Promise<Asked> {
  // What the answer cost; a billed answer that then turns out empty is still billed.
  let billed: Usage | null = null
  try {
    const answered = await runModelStep(
      context.models ?? DEFAULT_STEP_MODELS,
      { keys: [FOLLOW_UP_STEP], fallback: 'medium' },
      {
        prompt: buildFollowUpPrompt(context.step.readPrompt(), context.run, asked),
        label: 'Follow-up run',
        maxTurns: FOLLOW_UP_MAX_TURNS,
        schema: FOLLOW_UP_OUTPUT_SCHEMA,
        can: READ_ONLY,
        cwd: context.tree,
        timeoutMs: RUN_TIMEOUT_MS,
        effort: EFFORT.full,
        addDirs: [context.run.out],
        ...(context.settings === undefined ? {} : { settings: context.settings }),
      },
      context.exec,
    )
    billed = answered.usage
    const text = (answered.structured as { answer?: unknown } | null)?.answer
    if (typeof text !== 'string' || text.trim() === '') {
      throw new ReviewError('The follow-up run returned no answer.')
    }
    return { answer: { round: at.round, ...asked, answer: text.trim() }, usage: billed }
  } catch (error) {
    const { message, usage } = describeStepFailure(error)
    return {
      answer: { round: at.round, ...asked, error: firstLine(message) },
      usage: usage ?? billed,
      skipped: {
        pillar: FOLLOW_UP_PILLAR,
        reason: `Follow-up question ${at.index + 1} of round ${at.round} did not run, so the verifier judged without its answer: ${firstLine(message)}`,
      },
    }
  }
}

const entry = ({ answer, usage }: Asked): FollowUpEntry => ({
  round: answer.round,
  question: answer.question,
  paths: answer.paths,
  answered: answer.answer !== undefined,
  ...(answer.error === undefined ? {} : { error: answer.error }),
  costUsd: usage?.costUsd ?? null,
})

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
  while (rounds < limit && questionsOf(output).length > 0) {
    rounds += 1
    const round = rounds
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
      { ...input, followUps: { open: rounds < limit, answers: [...answers] } },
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
