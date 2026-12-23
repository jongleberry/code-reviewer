import type { RunTextCommand } from '../gh-cli/exec.mts'
import { classifyFailure } from '../gh-cli/failure.mts'
import { githubMessage, PendingReviewError } from './github-failure.mts'
import type { PullTarget } from './target.mts'

/**
 * Read only: the thread's root comment id, which the REST reply endpoint takes, and whether this
 * identity holds a pending review on the pull request. GitHub lists a pending review only to the
 * identity that owns it.
 */
const BEFORE_REPLY = `query($id: ID!) {
  node(id: $id) {
    ... on PullRequestReviewThread {
      comments(first: 1) { nodes { databaseId } }
      pullRequest { reviews(states: PENDING, first: 1) { nodes { databaseId } } }
    }
  }
}`

/** Read only: the newest comments of a thread, to see whether a reply whose POST failed landed. */
const LATEST = `query($id: ID!) {
  node(id: $id) {
    ... on PullRequestReviewThread { comments(last: 20) { nodes { body } } }
  }
}`

type Ids = { nodes?: { databaseId?: number }[] }
type BeforeReply = {
  data?: { node?: { comments?: Ids; pullRequest?: { reviews?: Ids } } | null }
}
type Latest = { data?: { node?: { comments?: { nodes?: { body?: string }[] } } | null } }

/**
 * Whether a reply whose body matches `body` after trimming whitespace is among the thread's newest
 * comments. A response without the thread's comments is a failed read, not an empty thread.
 */
async function landed(run: RunTextCommand, thread: string, body: string): Promise<boolean> {
  const out = await run(['api', 'graphql', '-f', `query=${LATEST}`, '-f', `id=${thread}`])
  const nodes = (JSON.parse(out) as Latest).data?.node?.comments?.nodes
  if (nodes === undefined) throw new Error(`thread ${thread} came back without its comments`)
  return nodes.some((node) => node.body?.trim() === body.trim())
}

/**
 * Replies in a review thread through REST, which publishes at once and never adds to a pending
 * review. Nothing is sent while this identity holds a pending review: a person submits or deletes
 * it first. When the POST fails in a way that may still have landed (a 5xx or a dropped
 * connection), the thread is read again: a reply found there counts as sent, and one that is not
 * is reported, never sent a second time.
 */
export async function replyInThread(
  target: PullTarget,
  run: RunTextCommand,
  thread: string,
  body: string,
): Promise<void> {
  const out = await run(['api', 'graphql', '-f', `query=${BEFORE_REPLY}`, '-f', `id=${thread}`])
  const node = (JSON.parse(out) as BeforeReply).data?.node
  const reviews = node?.pullRequest?.reviews?.nodes
  // A response without the review list is a failed read: it cannot say no pending review is open.
  if (reviews === undefined) {
    throw new Error(`thread ${thread} could not be read to check for a pending review`)
  }
  const pending = reviews[0]?.databaseId
  if (pending !== undefined) throw new PendingReviewError(pending, 'reply')
  const commentId = node?.comments?.nodes?.[0]?.databaseId
  if (commentId === undefined) throw new Error(`thread ${thread} has no root comment to reply to`)
  try {
    await run([
      'api',
      '--method',
      'POST',
      `repos/${target.repo}/pulls/${target.pr}/comments/${commentId}/replies`,
      '-f',
      `body=${body}`,
      '--silent',
    ])
  } catch (error) {
    if (classifyFailure(error).kind === 'permanent') throw error
    let found: boolean
    try {
      found = await landed(run, thread, body)
    } catch {
      throw new Error(
        `the reply failed (${githubMessage(error)}) and the thread could not be read to check whether it landed; it was not sent again`,
        { cause: error },
      )
    }
    if (found) return
    throw new Error(`the reply failed (${githubMessage(error)}) and is not in the thread`, {
      cause: error,
    })
  }
}
