import type { FollowUpContext } from './context.mts'
import { writeEarlier, type EarlierFile, type EarlierReview } from './earlier-file.mts'
import type { PrepareIo } from './prepare-io.mts'
import { preparePush } from './push-prepare.mts'
import type { PushFile } from './push-file.mts'
import type { Write } from './write-diff.mts'

/**
 * Classifies the push since the last review and writes `push.json`. A pull request with no posted
 * review but a whole, unposted review on this machine (`earlier`, looked up for the head) is measured against that one,
 * and `earlier.json` carries the review forward with the kind of push. A light push also writes
 * `push.json`; a `substantive` one does not, because the author has seen none of the unposted
 * review and the new review stays a whole review of the pull request. Without a checkout the push
 * cannot be classified, and neither can a conversation too long to trust that no review was
 * posted: nothing is carried.
 *
 * A pull request with a posted review stays a follow-up measured against that review, the one the
 * author saw: `push.json` and the threads are unchanged. A whole review this machine finished
 * later and never posted is also carried in `earlier.json`, with the kind of push from its own head
 * when the checkout can tell (otherwise none).
 */
export async function prepareEarlier(
  io: PrepareIo,
  out: string,
  write: Write,
  args: {
    tree?: string
    context: FollowUpContext
    headSha: string
    /** The paths the pull request changes. */
    changed: ReadonlySet<string>
    /** This machine's unposted review of an earlier head than the given one, if it has one; `after` is the posted review's head, which it must be newer than. */
    earlier?: ((headSha: string, after?: string) => EarlierReview | undefined) | undefined
  },
): Promise<{ push: PushFile | undefined; earlier: EarlierFile | undefined }> {
  const { tree, context, headSha } = args
  const posted = context.reviewedSha
  const local =
    posted !== null
      ? args.earlier?.(headSha, posted)
      : context.unread.ownReview
        ? undefined
        : args.earlier?.(headSha)
  const { file: push, kind } = await preparePush(io, out, write, {
    ...(tree === undefined ? {} : { tree }),
    reviewedSha: posted ?? local?.sha ?? null,
    headSha,
    baseSha: context.baseSha,
    changed: args.changed,
    lightOnly: posted === null && local !== undefined,
  })
  if (local === undefined) return { push, earlier: undefined }
  if (posted === null) {
    const adopted = kind === undefined ? undefined : { ...local, push: kind }
    if (adopted !== undefined) writeEarlier(out, adopted, write)
    return { push, earlier: adopted }
  }
  // The posted review decides the follow-up; the unposted one only adds findings, so its push is read, not written.
  const since =
    tree === undefined
      ? undefined
      : await io.push(tree, { reviewedSha: local.sha, headSha, baseSha: context.baseSha })
  const adopted = { ...local, push: since?.kind ?? null, postedSha: posted }
  writeEarlier(out, adopted, write)
  return { push, earlier: adopted }
}
