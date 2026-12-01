import { ReviewError } from './finding.mts'

/** The pull request head is not the one the review covers; the new head needs its own review. */
export class HeadMovedError extends ReviewError {
  /** False when the move was found before this run claimed the pull request: nothing is held. */
  readonly claimed: boolean

  constructor(
    current: string,
    reviewed: string,
    options: { message?: string; claimed?: boolean } = {},
  ) {
    super(
      options.message ??
        `Pull request head is ${current}, not the reviewed ${reviewed}; re-review the new head.`,
    )
    this.name = 'HeadMovedError'
    this.claimed = options.claimed ?? true
  }
}

/**
 * Raises what `review` reported of a head that moved: found before the claim (nothing is held and
 * the request is still unanswered), or during the steps, which keep the claim for a follow-up.
 */
export function throwIfMoved(ok: boolean, summary: Record<string, unknown>, reviewed: string) {
  if (summary.claimed === false && summary.reason === 'head moved') {
    throw new HeadMovedError('', reviewed, {
      message: 'Pull request head moved before the claim; re-review the new head.',
      claimed: false,
    })
  }
  if (!ok && summary.headMoved === true) {
    throw new HeadMovedError('', reviewed, { message: summary.error as string })
  }
}
