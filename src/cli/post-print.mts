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
