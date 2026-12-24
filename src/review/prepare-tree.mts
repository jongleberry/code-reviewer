import { joinAll } from '../join-all.mts'
import { DiffUnavailableError } from './diff-unavailable.mts'
import { HeadMovedError } from './head-moved.mts'
import type { PrepareIo } from './prepare-io.mts'

/** The checkout must be the pull request head, or the files read from it are not the change's. */
export async function checkTreeHead(io: PrepareIo, tree: string, headSha: string): Promise<void> {
  const treeHead = await io.treeHead(tree)
  if (treeHead !== headSha) {
    // A checkout of an older head is a head that moved after the checkout was made.
    throw new HeadMovedError(headSha, treeHead, {
      message: `--tree ${tree} is at ${treeHead}, not the pull request head ${headSha}; check out the head and run prepare again.`,
    })
  }
}

/**
 * Rethrows `error` from reading the pull request. A diff that GitHub refused is final only for the
 * head the checkout holds: when the author has pushed since, the refusal says nothing of the new
 * head, so the head moving is raised instead and the new head gets its own review, not a hold.
 */
async function rethrowAfterHeadCheck(
  io: PrepareIo,
  tree: string | undefined,
  error: unknown,
): Promise<never> {
  if (tree !== undefined && error instanceof DiffUnavailableError) {
    await checkTreeHead(io, tree, await io.headSha())
  }
  throw error
}

/** The first reads of a preparation. A failure is thrown once all of them have ended. */
export function readPull(io: PrepareIo, tree: string | undefined) {
  return joinAll([
    io.headSha(),
    io.diff(tree),
    io.files(tree),
    io.conversation(),
    io.trusted(),
    io.base(tree),
  ]).catch((error: unknown) => rethrowAfterHeadCheck(io, tree, error))
}
