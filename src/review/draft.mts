import { indexReviewFiles, type SanitizedReview } from '../review-payload/index.mts'
import { renderAnswer, type Answer } from './answers.mts'
import { buildReviews } from './build.mts'
import type { ReviewInput } from './finding.mts'
import type { ReviewIo } from './github.mts'
import { checkDraft, type DraftText } from './secrets.mts'

/** Scan the entire batch so private inspection includes every matching part. */
export function checkReview(
  reviews: readonly SanitizedReview[],
  paths: ReadonlySet<string> | undefined,
  answers: readonly Answer[] = [],
  replies: DraftText[] = [],
): void {
  const texts = reviews.flatMap((review, i) => [
    { source: `review ${i + 1} body`, text: review.body },
    ...review.comments.map((comment, j) => ({
      source: `review ${i + 1} inline ${j + 1}`,
      text: comment.body,
    })),
  ])
  checkDraft(
    [
      ...texts,
      ...answers.map((answer, i) => ({ source: `answer ${i + 1}`, text: renderAnswer(answer) })),
      ...replies,
    ],
    paths,
  )
}

/** Render without posting or changing labels, including when another rule already holds the draft. */
export function checkUnposted(
  input: ReviewInput,
  head: string,
  files: Awaited<ReturnType<ReviewIo['listFiles']>>,
  paths: ReadonlySet<string>,
  replies: DraftText[] = [],
): void {
  const reviews = buildReviews(
    input,
    head,
    indexReviewFiles(files),
    undefined,
    files.map((file) => file.filename),
  )
  checkReview(reviews, paths, input.answers, replies)
}
