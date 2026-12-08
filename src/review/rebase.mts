import type { RunTextCommand } from '../gh-cli/index.mts'
import { fetchDefaultBranch, fetchOpenPulls } from './stack-gh.mts'
import { detectStack } from './stack.mts'
import type { CheckRunStep } from './check-run.mts'

/** Why a pull request cannot be reviewed yet: it conflicts with its base, or its stack is not on the default branch. */
export type RebaseReason = 'conflict' | 'stack'

export type RebaseBlock = {
  reason: RebaseReason
  defaultBranch: string
  /** `conflict`: the branch the pull request conflicts with. `stack`: the base of the stack's bottom pull request. */
  branch: string
}

type PullRead = {
  state?: string
  mergeable?: boolean | null
  mergeableState?: string | null
  baseRef?: string
}

/**
 * Whether an open pull request needs a rebase before a review: GitHub reports a merge conflict
 * (`mergeable` false with state `dirty`), or the stack's bottom pull request does not target the
 * default branch. `mergeable` is computed lazily and reads null until GitHub has; that, and any
 * failed read, is "not known" and the review goes ahead, since a runtime problem degrades.
 */
export async function findRebaseBlock(
  run: RunTextCommand,
  repo: string,
  pr: number,
): Promise<RebaseBlock | undefined> {
  try {
    const pull = JSON.parse(
      await run([
        'api',
        `repos/${repo}/pulls/${pr}`,
        '-q',
        '{state, mergeable, mergeableState: .mergeable_state, baseRef: .base.ref}',
      ]),
    ) as PullRead
    if (pull.state !== 'open' || typeof pull.baseRef !== 'string') return undefined
    const defaultBranch = await fetchDefaultBranch(run, repo)
    if (pull.baseRef !== defaultBranch) {
      const stack = detectStack(pr, await fetchOpenPulls(run, repo), defaultBranch)
      // A pull request outside the list (a fork) has no known stack, so it is not declined for one.
      // The chain below it ends on the default branch when any member targets it; walking past a
      // member whose head is the default branch (a backport) must not hide that.
      const rooted = stack?.members
        .slice(0, stack.index + 1)
        .some((member) => member.baseRef === defaultBranch)
      if (stack !== undefined && rooted !== true) {
        return { reason: 'stack', defaultBranch, branch: stack.rootBase }
      }
    }
    if (pull.mergeable === false && pull.mergeableState === 'dirty') {
      return { reason: 'conflict', defaultBranch, branch: pull.baseRef }
    }
    return undefined
  } catch {
    return undefined
  }
}

/** The hidden marker that ties the comment to one head and reason, so the same pair is never posted twice. */
export const rebaseMarker = (headSha: string, reason: RebaseReason) =>
  `<!-- final-review-rebase sha=${headSha} reason=${reason} -->`

/** The comment to the author, one line and the marker. */
export function rebaseComment(block: RebaseBlock, headSha: string): string {
  const text =
    block.reason === 'conflict'
      ? `This pull request has merge conflicts with \`${block.branch}\`. Rebase to resolve them, then request the review again.`
      : `This stack's bottom pull request targets \`${block.branch}\`, not \`${block.defaultBranch}\`. Retarget it to \`${block.defaultBranch}\` and rebase, then request the review again.`
  return `${text}\n\n${rebaseMarker(headSha, block.reason)}`
}

/**
 * `action_required`, as for a hold: a check that needs the author must not read as a pass, and
 * `neutral` counts as one for a required check. It links the pull request, which GitHub requires.
 */
export function rebaseStep(block: RebaseBlock, url: string): CheckRunStep {
  return {
    conclusion: 'action_required',
    title: 'Rebase needed',
    summary:
      block.reason === 'conflict'
        ? `Merge conflicts with ${block.branch}.`
        : `The stack's bottom pull request targets ${block.branch}, not ${block.defaultBranch}.`,
    url,
  }
}

/**
 * Posts the comment once per head and reason. Returns whether it posted; false when this
 * reviewer already commented the same marker. `login` is the reviewer's own login, so another
 * commenter's copy of the marker does not silence it.
 */
export async function commentRebase(
  run: RunTextCommand,
  repo: string,
  pr: number,
  headSha: string,
  block: RebaseBlock,
  login: string | undefined,
): Promise<boolean> {
  const comments = `repos/${repo}/issues/${pr}/comments`
  const own = login === undefined ? '' : ` and .user.login == ${JSON.stringify(login)}`
  const seen = await run([
    'api',
    '--paginate',
    `${comments}?per_page=100`,
    '-q',
    `.[] | select((.body | contains(${JSON.stringify(rebaseMarker(headSha, block.reason))}))${own}) | .id`,
  ])
  if (seen.trim() !== '') return false
  await run(['api', '--method', 'POST', comments, '-f', `body=${rebaseComment(block, headSha)}`])
  return true
}
