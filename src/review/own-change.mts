import type { RunTextCommand } from '../gh-cli/index.mts'
import { parseNumstat } from './local-diff.mts'
import { mergeBase, supportsMergeTreeBase, treeGit, type TreeGit } from './push-git.mts'
import type { ChangedFile } from './triggers.mts'

/**
 * How the pull request's own diff changed between the reviewed head and the new head after history
 * was rewritten. `tree` is the reviewed change applied to the new fork point, so `patch` is what
 * the new head adds to or removes from that change, with the head's line numbers; changes that
 * came in from the base are on both sides and drop out.
 */
export type OwnChange = {
  /** The tree of the reviewed change on the new fork point; the patch's removed lines are read there. */
  tree: string
  patch: string
  /** The same diff with no context lines, which locates the changed lines for the unchanged-code filter. */
  zeroContext: string
  files: ChangedFile[]
}

/** The commits of the comparison: `reviewedBaseSha` is the base tip the earlier review used. */
export type OwnChangeShas = {
  reviewedSha: string
  reviewedBaseSha: string
  baseSha: string
  headSha: string
}

/** `change`, or the reason git could not compute it. */
export type OwnChangeResult = { change: OwnChange } | { problem: string }

const OBJECT_ID = /^[0-9a-f]{40,64}$/u
const firstLine = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).split('\n')[0] as string

const diffArgs = ['diff', '--no-color', '--no-ext-diff']

async function compute(git: TreeGit, shas: OwnChangeShas): Promise<OwnChangeResult> {
  const { reviewedSha, reviewedBaseSha, baseSha, headSha } = shas
  if (!(await supportsMergeTreeBase(git))) {
    return { problem: 'git is older than 2.40 (no merge-tree --merge-base)' }
  }
  const [oldFork, newFork] = await Promise.all([
    mergeBase(git, reviewedSha, reviewedBaseSha),
    mergeBase(git, headSha, baseSha),
  ])
  if (oldFork === undefined || newFork === undefined) {
    return { problem: 'The reviewed head or the head shares no ancestor with its base.' }
  }
  let merged: string
  try {
    merged = await git(
      'merge-tree',
      '--write-tree',
      `--merge-base=${oldFork}`,
      newFork,
      reviewedSha,
    )
  } catch (error) {
    return {
      problem: `The reviewed change does not apply to the new fork point without conflicts: ${firstLine(error)}`,
    }
  }
  const tree = (merged.split('\n')[0] as string).trim()
  if (!OBJECT_ID.test(tree)) return { problem: 'git merge-tree printed no tree.' }
  const [patch, zeroContext, numstat] = await Promise.all([
    git(...diffArgs, tree, headSha),
    git(...diffArgs, '--no-renames', '-U0', tree, headSha),
    git(...diffArgs, '--numstat', '-z', '-M', tree, headSha),
  ])
  return { change: { tree, patch, zeroContext, files: parseNumstat(numstat) } }
}

/**
 * Computes, in the local checkout, how the pull request's own diff changed across a rewrite, by
 * three-way merging the reviewed change onto the new fork point. Never rejects: a conflict (the
 * rebase resolved one), an old git, or a missing commit gives a `problem`, and the plan then
 * reviews in full.
 */
export async function ownChange(
  run: RunTextCommand,
  tree: string,
  shas: OwnChangeShas,
): Promise<OwnChangeResult> {
  const git = treeGit(run, tree)
  try {
    // The reviewed head may have been force-pushed away; a failed fetch shows up as a missing commit.
    await git(
      'fetch',
      '--quiet',
      'origin',
      shas.reviewedSha,
      shas.reviewedBaseSha,
      shas.baseSha,
      shas.headSha,
    ).catch(() => '')
    return await compute(git, shas)
  } catch (error) {
    return {
      problem: `Git could not compute the change to the pull request's own diff: ${firstLine(error)}`,
    }
  }
}
