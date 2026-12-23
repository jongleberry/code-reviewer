import { randomUUID } from 'node:crypto'

import { validateGitHubBodyLength } from '../gh-cli/body-length.mts'
import {
  indexReviewFiles,
  placeReviewComment,
  rewriteSnappedSuggestion,
  type CommentableIndex,
  type ReviewComment,
  type ReviewEvent,
  type ReviewFile,
  type SanitizedReview,
} from '../review-payload/index.mts'
import { createGhReviewIo } from '../review/github.mts'
import { postReviews } from '../review/submit.mts'
import { isTrustedAuthor, resolveTrustedAuthors } from '../review/trust.mts'
import { resolvePull, type PullConfig } from './config.mts'
import {
  bodyFinding,
  findingMarker,
  readReviewMarker,
  reviewMarker,
  withoutMarkers,
} from './markers.mts'
import { OWN_MARKER } from './review-format.mts'
import { assertReview, type NewFinding, type NewReview } from './review-input.mts'
import { resolveReviewer, type ReviewerConfig } from './reviewer.mts'

export type PostConfig = PullConfig & {
  /** Posting needs a marker, so that the system can find the review again. */
  reviewer: ReviewerConfig & { marker: string }
}

export type PostOptions = {
  /** Return what would be posted, and post nothing. */
  dryRun?: boolean | undefined
}

export type PostResult = {
  /** False for a dry run, and when a review with this `postId` was already there. */
  posted: boolean
  /** Null for a dry run. */
  url: string | null
  postId: string
  /** `COMMENT` when GitHub refused the event asked for, as it does for one's own pull request. */
  event: ReviewEvent
  /** Where each finding went, in the order given. One with no line in the diff goes in the review body. */
  placements: ('inline' | 'body')[]
  /** What was posted, or for a dry run or a repeated `postId`, what would have been. */
  payload: SanitizedReview
  warnings: string[]
}

/** The pull request has another head than the one reviewed, so nothing was posted. */
export class HeadMovedError extends Error {
  readonly reviewedSha: string
  readonly headSha: string
  constructor(reviewedSha: string, headSha: string) {
    super(`The head moved from ${reviewedSha} to ${headSha}, so the review was not posted.`)
    this.name = 'HeadMovedError'
    this.reviewedSha = reviewedSha
    this.headSha = headSha
  }
}

function inlineComment(
  marker: string,
  finding: NewFinding,
  index: CommentableIndex,
): ReviewComment | null {
  const { title, severity, data, path, line, startLine, side = 'RIGHT' } = finding
  if (path === undefined || line === undefined) return null
  const text = withoutMarkers(marker, finding.body)
  const comment = {
    path,
    line,
    side,
    body: `${findingMarker(marker, { title, severity, data })}\n${text}`,
    ...(startLine === undefined || startLine === line
      ? {}
      : { start_line: startLine, start_side: side }),
  }
  return placeReviewComment(comment, index)
}

function build(marker: string, review: NewReview, postId: string, files: readonly ReviewFile[]) {
  const { body, event = 'COMMENT', findings = [], ...facts } = review
  const index = indexReviewFiles(files)
  const placed = findings.map((finding) => inlineComment(marker, finding, index))
  const inBody = findings.flatMap(({ body: text, title, severity, data, path, line }, at) => {
    if (placed[at] !== null) return []
    // GitHub cannot apply a suggestion outside an inline comment.
    const shown = rewriteSnappedSuggestion(withoutMarkers(marker, text))
    return [bodyFinding(marker, { title, severity, path, line, data }, shown)]
  })
  const head = `${reviewMarker(marker, { ...facts, postId })}\n${withoutMarkers(marker, body)}`
  const payload: SanitizedReview = {
    event,
    commit_id: review.sha,
    body: [head, ...inBody].join('\n\n'),
    comments: placed.filter((comment) => comment !== null),
  }
  for (const text of [payload.body, ...payload.comments.map((comment) => comment.body)]) {
    const { ok, characterCount, maxCharacterCount } = validateGitHubBodyLength(text)
    if (!ok) {
      throw new Error(
        `A review or comment body has ${characterCount} characters; GitHub takes ${maxCharacterCount}.`,
      )
    }
  }
  const placements = placed.map((comment) => (comment === null ? 'body' : 'inline'))
  return { payload, placements }
}

/**
 * Posts one review with its findings as inline comments, for the exact commit that was reviewed.
 * It posts nothing and throws when the head moved (`HeadMovedError`), when the text seems to hold a
 * secret, when the login has an unsubmitted review, or when `gh` posts as a login not in
 * `reviewer.logins`. An App's token cannot tell its login, so there a wrong name still posts, and
 * the review is not found again. A repeated call with the same `postId` does
 * not post twice.
 */
export async function postReview(
  config: PostConfig,
  review: NewReview,
  options: PostOptions = {},
): Promise<PostResult> {
  const { target, gh } = resolvePull(config)
  assertReview(review)
  const { marker } = config.reviewer
  if (marker === OWN_MARKER) {
    throw new Error(`\`${OWN_MARKER}\` is code-reviewer's own marker: choose another to post with.`)
  }
  const { logins } = await resolveReviewer(config.reviewer, gh)
  if (config.reviewer.logins !== undefined) {
    // Posted by another login, the review could not be found again, and a retry would repeat it.
    const [poster] = await resolveTrustedAuthors(gh, async () => undefined)
    if (poster !== undefined && !isTrustedAuthor(poster, logins)) {
      throw new Error(`\`gh\` posts as ${poster}, which is not in \`reviewer.logins\`.`)
    }
  }
  const io = createGhReviewIo(target, gh)
  const postId = review.postId ?? randomUUID()
  const files = await io.listFiles()
  const { payload, placements } = build(marker, review, postId, files)
  const result = { postId, event: payload.event, placements, payload, warnings: [] }
  if (options.dryRun === true) return { ...result, posted: false, url: null }

  const marks = (body: string) => readReviewMarker(marker, body)?.postId === postId
  const listed = await io.listReviews()
  const earlier = listed.find((one) => isTrustedAuthor(one.author, logins) && marks(one.body))
  if (earlier !== undefined) return { ...result, posted: false, url: earlier.url }
  const headSha = await io.headSha()
  if (headSha !== review.sha) throw new HeadMovedError(review.sha, headSha)
  const known = new Set(listed.map((one) => one.id))
  const paths = new Set(files.map((file) => file.filename))
  const sent = await postReviews(io, [payload], undefined, { trusted: logins, known, marks }, paths)
  const { event, warnings } = sent
  const delivered = { ...payload, event }
  const url = sent.urls[0] as string
  return { ...result, payload: delivered, posted: true, url, event, warnings }
}
