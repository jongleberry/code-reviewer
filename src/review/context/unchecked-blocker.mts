import { withoutSnapNote } from '../../review-payload/remap.mts'
import type { ReviewThread, ThreadComment } from '../context-query.mts'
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
  const { nodes, totalCount = nodes.length } = thread.comments
  // The tail holds the newest comments of a thread longer than what `nodes` reads.
  const tail = thread.tail?.nodes ?? []
  const states = (comments: readonly ThreadComment[]) =>
    comments
      .filter((comment) => isTrustedAuthor(comment.author?.login, trusted))
      .flatMap((comment) => parseReplyMarker(comment.body)?.state ?? [])
  // Comments between the two were not read, and one may have reopened what an earlier one settled.
  const latest = states(totalCount > nodes.length + tail.length ? tail : [...nodes, ...tail])
  // A later "still open" keeps the lowered severity, so any downgrade ends the blocker.
  return latest.at(-1) !== 'settled' && !states([...nodes, ...tail]).includes('downgraded')
}

/** The text of a posted inline finding under its heading line. */
export function postedText(body: string): string {
  return withoutSnapNote(body)
    .replace(/^[^\n]*\n*/u, '')
    .trim()
}
