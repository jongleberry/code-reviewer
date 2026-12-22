import { withoutSnapNote } from '../../review-payload/remap.mts'
import type { ReviewThread } from '../context-query.mts'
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
  const judged = thread.comments.nodes
    .filter((comment) => isTrustedAuthor(comment.author?.login, trusted))
    .flatMap((comment) => parseReplyMarker(comment.body) ?? [])
    .at(-1)
  return judged === undefined || judged.state === 'open'
}

/** The text of a posted inline finding under its heading line. */
export function postedText(body: string): string {
  return withoutSnapNote(body)
    .replace(/^[^\n]*\n*/u, '')
    .trim()
}
