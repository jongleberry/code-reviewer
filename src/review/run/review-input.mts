import { randomUUID } from 'node:crypto'

import type { Dependency } from '../dependency.mts'
import type { Effort, Finding, ReviewInput, SkippedPillar } from '../finding.mts'
import type { FocusAnswer } from '../focus.mts'
import type { Question } from '../question.mts'
import { noteFields } from './review-support.mts'
import type { RunDir } from './pillar-prompt.mts'
import type { ReviewVerifierOutput } from './verify-output.mts'

/** The `review.json` the verifier's answer, the second checks and the run's own notes add up to. */
export function buildReviewInput(parts: {
  effort: Effort
  output: ReviewVerifierOutput
  skipped: SkippedPillar[]
  findings: Finding[]
  questions: Question[]
  run: RunDir
  dependencies: Dependency[]
  /** Hash of the title and description `prepare` read. */
  descriptionHash?: string | undefined
  /** Informational parts: the focus step's answers, and the repository's static checks by tool name from `prepare`. Each is absent or empty when there is none. */
  extras?: {
    focus?: FocusAnswer[] | undefined
    checks?: readonly string[] | undefined
    /** Changed files the review could not read, after the completion pass. */
    unread?: readonly string[] | undefined
  }
}): ReviewInput {
  const { effort, output, skipped, findings, questions, run, dependencies, extras } = parts
  const { descriptionHash } = parts
  const { focus, checks, unread } = extras ?? {}
  return {
    reviewId: randomUUID(),
    descriptionHash,
    effort,
    summary: output.summary,
    skipped,
    findings,
    questions,
    ...(output.flags === undefined ? {} : { flags: output.flags }),
    ...noteFields(run),
    ...(dependencies.length === 0 ? {} : { dependencies }),
    ...(output.regressionPrevent === undefined
      ? {}
      : { regressionPrevent: output.regressionPrevent }),
    ...(output.splitProposal === undefined ? {} : { splitProposal: output.splitProposal }),
    ...(output.impact === undefined ? {} : { impact: output.impact }),
    ...(output.answers === undefined || output.answers.length === 0
      ? {}
      : { answers: output.answers }),
    ...(focus === undefined || focus.length === 0 ? {} : { focus }),
    ...(checks === undefined || checks.length === 0 ? {} : { checks: [...checks] }),
    ...(unread === undefined || unread.length === 0 ? {} : { unread: [...unread] }),
  }
}
