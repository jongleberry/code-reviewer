import { HeadMovedError } from '../review/head-moved.mts'
import { abortReview, type PullTarget } from '../review/index.mts'
import {
  commentDecline,
  findRebaseBlock,
  rebaseStep,
  type RebaseBlock,
  type RebaseReason,
} from '../review/rebase.mts'
import { splitRepo } from '../gh-cli/index.mts'
import type { ReviewDeps } from './deps.mts'
import { checkRunFor, labelsFor } from './review-settings.mts'

const REASONS: Record<RebaseReason, (block: RebaseBlock) => string> = {
  conflict: (block) => `rebase needed: merge conflicts with ${block.branch}`,
  'native-stack': (block) =>
    `rebase needed: targets ${block.branch}, not ${block.defaultBranch}, and is in no native stack`,
  stack: (block) => `rebase needed: the stack targets ${block.branch}, not ${block.defaultBranch}`,
}

/**
 * Ends a claimed request whose pull request needs a rebase (a merge conflict, or a stack that does
 * not end on the default branch): comments once per head and reason, gives the claim back with
 * no hold and no request, and completes the check run as `action_required`. Undefined when the
 * review can go ahead. A comment that fails is reported in `reason`; the request still ends.
 */
export async function declineIfRebaseNeeded(deps: ReviewDeps, target: PullTarget, headSha: string) {
  const { owner, name } = splitRepo(target.repo)
  const run = deps.runner(owner, name)
  const block = await findRebaseBlock(run, target.repo, target.pr)
  if (block === undefined) return undefined
  return decline(deps, target, headSha, block)
}

export async function decline(
  deps: ReviewDeps,
  target: PullTarget,
  headSha: string,
  block: RebaseBlock | { reason: 'dependency'; problem: string },
) {
  if (block.reason === 'dependency') {
    const current = await deps.createIo(target).headSha()
    if (current !== headSha) throw new HeadMovedError(current, headSha)
  }
  const { owner, name } = splitRepo(target.repo)
  const run = deps.runner(owner, name)
  let note = ''
  try {
    const { login } = await deps.authIdentity()
    await commentDecline(run, target.repo, target.pr, headSha, block, login)
  } catch (error) {
    note = ` (the comment could not be posted: ${error instanceof Error ? error.message : String(error)})`
  }
  const io = deps.createLabelIo(target)
  await abortReview(io, await labelsFor(deps, target.repo))
  const url = `https://github.com/${target.repo}/pull/${target.pr}`
  const step =
    block.reason === 'dependency'
      ? {
          conclusion: 'action_required' as const,
          title: 'Clarify the dependency',
          summary: block.problem,
          url,
        }
      : rebaseStep(block, url)
  const checkRun = await checkRunFor(deps, target, step, headSha)
  const reason = block.reason === 'dependency' ? block.problem : REASONS[block.reason](block)
  return { claimed: false as const, reason: reason + note, labels: await io.labels(), checkRun }
}
