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

/**
 * The resolved blockers without the older copies of one that was posted again: the newest thread of
 * a finding speaks for it, whatever its state. `posted` is every finding with a thread, oldest first.
 */
export function withoutReposted(
  resolved: readonly PriorFinding[],
  posted: readonly PriorFinding[],
): PriorFinding[] {
  return resolved.filter(({ pillar, path, title, threadId }) => {
    const newest = posted.findLast(
      (other) => other.pillar === pillar && other.path === path && other.title === title,
    )
    return newest?.threadId === threadId
  })
}

/** The text of a posted inline finding under its heading line. */
export function postedText(body: string): string {
  return withoutSnapNote(body)
    .replace(/^[^\n]*\n*/u, '')
    .trim()
}
