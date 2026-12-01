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
