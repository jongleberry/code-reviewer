import { withoutSnapNote } from '../../review-payload/remap.mts'
import type { ReviewThread } from '../context-query.mts'
import type { PriorFinding } from '../context.mts'
import { parseReplyMarker } from '../replies/marker.mts'
import { isTrustedAuthor } from '../trust.mts'

/**
 * Whether someone else resolved the thread of a blocking finding that this reviewer has not itself
 * settled or lowered: a claim that the defect is gone, which no review has confirmed.
 */
export function isUncheckedBlocker(
  thread: ReviewThread,
  severity: string,
  trusted: ReadonlySet<string>,
): boolean {
  if (!thread.isResolved || severity !== 'blocking') return false
  if (isTrustedAuthor(thread.resolvedBy?.login, trusted)) return false
  // The tail holds the newest comments of a thread longer than what `nodes` reads.
  const judged = [...thread.comments.nodes, ...(thread.tail?.nodes ?? [])]
    .filter((comment) => isTrustedAuthor(comment.author?.login, trusted))
    .flatMap((comment) => parseReplyMarker(comment.body) ?? [])
  // A later "still open" keeps the lowered severity, so any downgrade ends the blocker.
  return (
    judged.at(-1)?.state !== 'settled' && !judged.some((marker) => marker.state === 'downgraded')
  )
}

/** A finding with a thread, and the review that posted it. */
export type PostedFinding = { finding: PriorFinding; reviewId: string }

/**
 * The resolved blockers without the older copies of one that a later review posted again: the newest
 * thread of a finding speaks for it, whatever its state. Two of one review are different findings,
 * even under the same title. `posted` is every finding with a thread, oldest first.
 */
export function withoutReposted(
  resolved: readonly PostedFinding[],
  posted: readonly PostedFinding[],
): PriorFinding[] {
  return resolved
    .filter(({ finding: { pillar, path, title }, reviewId }) => {
      const newest = posted.findLast(
        ({ finding }) =>
          finding.pillar === pillar && finding.path === path && finding.title === title,
      )
      return newest?.reviewId === reviewId
    })
    .map(({ finding }) => finding)
}

/** The text of a posted inline finding under its heading line. */
export function postedText(body: string): string {
  return withoutSnapNote(body)
    .replace(/^[^\n]*\n*/u, '')
    .trim()
}
