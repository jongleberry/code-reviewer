import type { CheckRunResult, PostOutcome } from '../review/index.mts'

export const checkProblemOf = (checkRun: CheckRunResult): string | undefined =>
  checkRun.status === 'failed'
    ? `the review is posted, but its check run was not completed: ${checkRun.error}`
    : undefined

export const withoutPlacements = ({
  placements: _placements,
  firstReview: _first,
  ...rest
}: PostOutcome) => rest

/** The `PostResult` field for an earlier question thread that could not be resolved; empty when none. */
export const staleProblemOf = (stale: {
  staleQuestions?: { problem?: string }
}): { staleQuestionsProblem?: string } =>
  stale.staleQuestions?.problem === undefined
    ? {}
    : { staleQuestionsProblem: stale.staleQuestions.problem }
