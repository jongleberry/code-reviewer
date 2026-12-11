import { createHash } from 'node:crypto'

export const MARKER_RE =
  /<!-- final-review sha=([0-9a-f]{40}) verdict=([A-Za-z-]+) effort=([a-z]+) -->/u

/**
 * Hidden marker beside the verdict marker: a hash of the title and description the review read.
 * It is a separate comment so every reader of `MARKER_RE` keeps matching; a review without it
 * counts as having seen the current description.
 */
export const DESCRIPTION_MARKER_RE = /<!-- final-review-description ([0-9a-f]{64}) -->/u

export function descriptionMarker(hash: string): string {
  return `<!-- final-review-description ${hash} -->`
}

/** Hash of what the reviewer reads as the pull request description: its title and body. */
export function descriptionHash(title: string, body: string): string {
  const text = `${title.trim()}\n${body.replace(/\r\n/gu, '\n').trim()}`
  return createHash('sha256').update(text).digest('hex')
}

/** Whether the description changed since the review `reviewBody`: only a review that recorded a hash can say so. */
export function descriptionChangedSince(reviewBody: string | undefined, current: string): boolean {
  const reviewed = DESCRIPTION_MARKER_RE.exec(reviewBody ?? '')?.[1]
  return reviewed !== undefined && reviewed !== current
}

/** Marker on the continuation parts of a review split over several posts. */
export const PART_MARKER_RE = /<!-- final-review-part sha=([0-9a-f]{40}) part=(\d+) -->/u

/**
 * Whether `body` is part `part` (0-based) of the review of `headSha`: the first part carries the
 * verdict marker, every later one its part marker (numbered from 1, so index 1 is `part=2`).
 */
export function marksPart(body: string, headSha: string, part: number): boolean {
  if (part === 0) return MARKER_RE.exec(body)?.[1] === headSha
  const found = PART_MARKER_RE.exec(body)
  return found?.[1] === headSha && Number(found[2]) === part + 1
}

/** Hidden marker on every part of one produced review; `post` skips a review whose id is already on the pull request. */
export const ID_MARKER_RE = /<!-- final-review-id ([A-Za-z0-9_-]{8,64}) -->/u

export const REVIEW_ID_RE = /^[A-Za-z0-9_-]{8,64}$/u

export function idMarker(reviewId: string): string {
  return `<!-- final-review-id ${reviewId} -->`
}

/** Whether `body` is part `part` of the review with this id, posted for `headSha`. */
export function marksReviewPart(
  body: string,
  headSha: string,
  part: number,
  reviewId: string,
): boolean {
  return ID_MARKER_RE.exec(body)?.[1] === reviewId && marksPart(body, headSha, part)
}

/**
 * The review id every confirmed part carries. Parts are matched by head and part number, so a
 * recovery can confirm another draft's continuation; mixed ids name no review that landed whole.
 */
export function landedId(confirmed: ReadonlyArray<{ reviewId?: string }>): {
  landedReviewId?: string
} {
  const ids = new Set(confirmed.map(({ reviewId }) => reviewId))
  const [only] = ids
  return ids.size === 1 && only !== undefined ? { landedReviewId: only } : {}
}
