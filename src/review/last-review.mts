import { ID_MARKER_RE, MARKER_RE, PART_MARKER_RE } from './markers.mts'

/**
 * The newest review instance: the last non-skip review carrying a main marker, and the
 * continuation parts posted after it for the same head. Older reviews of the same head and
 * reviews without a marker are not part of it.
 */
export function latestInstance<T extends { body: string }>(
  own: readonly T[],
  sha: string | undefined,
) {
  const first = own.findLastIndex((review) => {
    const marker = MARKER_RE.exec(review.body)
    return marker !== null && marker[1] === sha && marker[2] !== 'Skipped'
  })
  if (sha === undefined || first === -1) return []
  const rest = own.slice(first + 1)
  const end = rest.findIndex((review) => MARKER_RE.test(review.body))
  const parts = (end === -1 ? rest : rest.slice(0, end)).filter(
    (review) => PART_MARKER_RE.exec(review.body)?.[1] === sha,
  )
  return [own[first] as T, ...parts]
}

/**
 * Whether `body` is the first part of a full review, which reads every thread. A light follow-up can
 * omit earlier findings that are still open, and a `replies` review reads only the threads it judged.
 */
function isFullReview(body: string): boolean {
  const marker = MARKER_RE.exec(body)
  if (marker === null || marker[2] === 'Skipped') return false
  // chooseMode and followUp reserve medium and high for full reviews. Light pushes use low.
  if (marker[3] !== 'medium' && marker[3] !== 'high') return false
  return ID_MARKER_RE.exec(body)?.[1]?.startsWith('replies-') !== true
}

/** When the newest full review was submitted. It read every author reply posted before that. */
export function lastFullReviewAt(
  own: ReadonlyArray<{ body: string; submittedAt: string | null }>,
): string | undefined {
  return own.findLast((review) => isFullReview(review.body))?.submittedAt ?? undefined
}

/** An approval can carry non-blocking findings. Read only the count in the rendered header. */
export function fullReviewClearedHead(body: string, headSha: string): boolean {
  const marker = MARKER_RE.exec(body)
  if (marker?.[1] !== headSha || marker[2] !== 'Approve') return false
  if (!isFullReview(body)) return false
  const counts = body.split('\n\n', 3)[2]
  return counts === `Reviewed \`${headSha.slice(0, 12)}\` at ${marker[3]} effort · no findings`
}
