import type { RunTextCommand } from '../gh-cli/exec.mts'
import { fetchConversation, type PrConversation } from '../review/context-query.mts'
import type { PullTarget } from '../review/target.mts'
import type { Reviewer } from './reviewer.mts'

/** Drops the reviews and comments the login has not submitted: GitHub shows those to it alone. */
function withoutDrafts(pull: PrConversation): PrConversation {
  const isDraft = (review: { state: string }) => review.state === 'PENDING'
  const drafts = new Set(pull.reviews.nodes.filter(isDraft).map((review) => review.id))
  if (drafts.size === 0) return pull
  const posted = <T extends { pullRequestReview: { id: string } | null }>(comments: T[]) =>
    comments.filter((comment) => !drafts.has(comment.pullRequestReview?.id ?? ''))
  const threads = pull.reviewThreads.nodes.map((thread) => {
    const { nodes, totalCount = nodes.length } = thread.comments
    // The tail overlaps the first comments in a short thread, and a draft counts once.
    const end = thread.tail?.nodes ?? []
    const last = end.slice(Math.max(0, end.length - (totalCount - nodes.length)))
    const kept = posted(nodes)
    const tail = posted(last)
    const dropped = nodes.length - kept.length + last.length - tail.length
    const comments = { nodes: kept, totalCount: totalCount - dropped }
    return { ...thread, comments, tail: { nodes: tail } }
  })
  return {
    ...pull,
    reviews: { ...pull.reviews, nodes: pull.reviews.nodes.filter((review) => !isDraft(review)) },
    reviewThreads: {
      ...pull.reviewThreads,
      nodes: threads.filter((thread) => thread.comments.nodes.length > 0),
    },
  }
}

/** The posted conversation with its resolved threads, back to the reviewer's last review. */
export async function readConversation(
  target: PullTarget,
  gh: RunTextCommand,
  reviewer: Reviewer,
  comments?: number,
): Promise<PrConversation> {
  const pull = await fetchConversation(target, gh, {
    trusted: reviewer.logins,
    includeResolved: true,
    // A review that only posted inline findings is read with its threads, wherever the walk stops.
    isReview: (review) =>
      review.state !== 'PENDING' && reviewer.format.read(review, false) !== undefined,
    ...(comments === undefined ? {} : { comments }),
  })
  return withoutDrafts(pull)
}
