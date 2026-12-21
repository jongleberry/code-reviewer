import { failureText } from '../gh-cli/failure.mts'

const MESSAGE_LIMIT = 300

/** GitHub's own message from a failed `gh` run: the first line that is not the command echo, on one line, at most `MESSAGE_LIMIT` characters. */
export function githubMessage(error: unknown): string {
  const line = failureText(error)
    .split('\n')
    .map((text) => text.replace(/\s+/gu, ' ').trim())
    .find((text) => text !== '' && !text.startsWith('Command failed'))
  const text = line ?? 'no message'
  return text.length > MESSAGE_LIMIT ? `${text.slice(0, MESSAGE_LIMIT - 1)}…` : text
}

/** A pending review of this identity is on the pull request, so GitHub would refuse a new one. */
export class PendingReviewError extends Error {
  readonly reviewId: number
  constructor(reviewId: number, what: 'review' | 'reply' = 'review') {
    super(
      `A pending review (id ${reviewId}) is on the pull request, so no ${what} was posted. A person must submit or delete it.`,
    )
    this.name = 'PendingReviewError'
    this.reviewId = reviewId
  }
}

/** The pending-review check before a post could not read the reviews, so nothing was posted. */
export class PendingCheckError extends Error {
  constructor(cause: unknown) {
    super(
      `Could not check for a pending review before posting (${githubMessage(cause)}), so no review was posted.`,
      { cause },
    )
    this.name = 'PendingCheckError'
  }
}
