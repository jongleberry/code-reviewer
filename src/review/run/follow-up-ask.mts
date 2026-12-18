import { describeStepFailure } from '../../harness/runner.mts'
import { EFFORT, READ_ONLY } from '../../harness/types.mts'
import type { Exec } from '../benchmark/exec.mts'
import { sumCosts, type Usage } from '../benchmark/usage.mts'
import { ReviewError, type SkippedPillar } from '../finding.mts'
import { FOLLOW_UP_MAX_TURNS, FOLLOW_UP_PILLAR, FOLLOW_UP_STEP } from '../follow-ups.mts'
import { DEFAULT_STEP_MODELS, runModelStep, type StepModels } from '../models.mts'
import {
  buildFollowUpPrompt,
  FOLLOW_UP_OUTPUT_SCHEMA,
  type FollowUpAnswer,
  type FollowUpQuestion,
} from './follow-up-prompt.mts'
import type { RunDir } from './pillar-prompt.mts'
import { RUN_TIMEOUT_MS } from './types.mts'

/** One question the verifier asked and what became of it, as `report.json` shows it. */
export type FollowUpEntry = {
  round: number
  question: string
  paths: string[]
  answered: boolean
  /** Why there is no answer. */
  error?: string
  costUsd: number | null
  /** costUsd covers only the calls with a known price. */
  partialCost?: true
}

export type FollowUpStep = {
  /** The most rounds to run; 0 runs the verifier once, as a review without follow-ups does. */
  rounds: number
  /** The text of `follow-up.md`; read only when a subagent runs. */
  readPrompt(): string
}

export type Asked = {
  answer: FollowUpAnswer
  usage: Usage | null
  skipped?: SkippedPillar
}

const firstLine = (text: string) => (text.split('\n')[0] as string).slice(0, 160)

/** Runs one question in a fresh subagent. It never throws, except for a ceiling stop which the caller checks for. */
export async function ask(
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

export const entry = ({ answer, usage }: Asked): FollowUpEntry => ({
  round: answer.round,
  question: answer.question,
  paths: answer.paths,
  answered: answer.answer !== undefined,
  ...(answer.error === undefined ? {} : { error: answer.error }),
  ...sumCosts([usage ?? null]),
})
