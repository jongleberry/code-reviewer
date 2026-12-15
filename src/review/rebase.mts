import { createHash } from 'node:crypto'
import type { RunTextCommand } from '../gh-cli/index.mts'
import { fetchDefaultBranch } from './stack-gh.mts'
import type { CheckRunStep } from './check-run.mts'

/**
 * Why a pull request cannot be reviewed yet: it conflicts with its base, its base is not the
 * default branch and it is in no native GitHub stack, or its native stack is not on the default branch.
 */
export type RebaseReason = 'conflict' | 'native-stack' | 'stack'

export type RebaseBlock = {
  reason: RebaseReason
  defaultBranch: string
  /** `conflict`: the branch the pull request conflicts with. `native-stack`: the pull request's own base. `stack`: the base of its native stack. */
  branch: string
}

type PullRead = {
  state?: string
  mergeable?: boolean | null
  mergeableState?: string | null
  baseRef?: string
}

/**
 * The base branch of the native GitHub stack the pull request is in, `null` when it is in none, and
 * `undefined` when the stacks API cannot say (a 404 where the feature is unavailable, or any other
 * failure): the review then goes ahead, since a runtime problem degrades.
 */
async function nativeStackBase(
  run: RunTextCommand,
  repo: string,
  pr: number,
): Promise<string | null | undefined> {
  try {
    const listed = await run([
      'api',
      '--paginate',
      `repos/${repo}/stacks?pull_request=${pr}&per_page=100`,
      '-q',
      '.[].number',
    ])
    const [number] = listed.split('\n').filter((line) => line.trim() !== '')
    if (number === undefined) return null
    const base = (
      await run(['api', `repos/${repo}/stacks/${number.trim()}`, '-q', '.base.ref'])
    ).trim()
    return base === '' ? undefined : base
  } catch {
    return undefined
  }
}

/**
 * Whether an open pull request needs a rebase before a review. A pull request whose base is not
 * the default branch is reviewed only inside a native GitHub stack (`stacks?pull_request=`) whose
 * base is the default branch; outside one it is declined (`native-stack`), and in one on another
 * base it is declined (`stack`). Otherwise GitHub's merge conflict (`mergeable` false with state
 * `dirty`) declines it. `mergeable` is computed lazily and reads null until GitHub has; that, an
 * unreadable stacks API and any failed read are "not known" and the review goes ahead.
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
      const root = await nativeStackBase(run, repo, pr)
      if (root === null) return { reason: 'native-stack', defaultBranch, branch: pull.baseRef }
      if (root !== undefined && root !== defaultBranch) {
        return { reason: 'stack', defaultBranch, branch: root }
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

const COMMENTS: Record<RebaseReason, (block: RebaseBlock) => string> = {
  conflict: (block) =>
    `This pull request has merge conflicts with \`${block.branch}\`. Rebase to resolve them, then request the review again.`,
  'native-stack': (block) =>
    `This pull request targets \`${block.branch}\`, not \`${block.defaultBranch}\`. Open it as a native GitHub stacked pull request (\`gh stack\`) or retarget it to \`${block.defaultBranch}\`, then request the review again.`,
  stack: (block) =>
    `This stack is based on \`${block.branch}\`, not \`${block.defaultBranch}\`. Retarget its bottom pull request to \`${block.defaultBranch}\` and rebase, then request the review again.`,
}

/** The comment to the author, one line and the marker. */
export function rebaseComment(block: RebaseBlock, headSha: string): string {
  return `${COMMENTS[block.reason](block)}\n\n${rebaseMarker(headSha, block.reason)}`
}

const STEPS: Record<RebaseReason, { title: string; summary: (block: RebaseBlock) => string }> = {
  conflict: { title: 'Rebase needed', summary: (block) => `Merge conflicts with ${block.branch}.` },
  'native-stack': {
    title: 'Native stack needed',
    summary: (block) =>
      `Targets ${block.branch}, not ${block.defaultBranch}, and is in no native GitHub stack.`,
  },
  stack: {
    title: 'Rebase needed',
    summary: (block) => `The stack is based on ${block.branch}, not ${block.defaultBranch}.`,
  },
}

/**
 * `action_required`, as for a hold: a check that needs the author must not read as a pass, and
 * `neutral` counts as one for a required check. It links the pull request, which GitHub requires.
 */
export function rebaseStep(block: RebaseBlock, url: string): CheckRunStep {
  const step = STEPS[block.reason]
  return {
    conclusion: 'action_required',
    title: step.title,
    summary: step.summary(block),
    url,
  }
}

/**
 * Posts the comment once per head and reason. Returns whether it posted; false when this
 * reviewer already commented the same marker. `login` is the reviewer's own login, so another
 * commenter's copy of the marker does not silence it.
 */
export async function commentDecline(
  run: RunTextCommand,
  repo: string,
  pr: number,
  headSha: string,
  block: RebaseBlock | { reason: 'dependency'; problem: string },
  login: string | undefined,
): Promise<boolean> {
  const marker =
    block.reason === 'dependency'
      ? `<!-- final-review-dependency sha=${headSha} problem=${createHash('sha256').update(block.problem).digest('hex')} -->`
      : rebaseMarker(headSha, block.reason)
  const body =
    block.reason === 'dependency'
      ? `${block.problem} Update the description to use \`owner/repo#number\` for another repository or \`#number\` for this one, then request the review again.\n\n${marker}`
      : rebaseComment(block, headSha)
  const comments = `repos/${repo}/issues/${pr}/comments`
  const own = login === undefined ? '' : ` and .user.login == ${JSON.stringify(login)}`
  const seen = await run([
    'api',
    '--paginate',
    `${comments}?per_page=100`,
    '-q',
    `.[] | select((.body | contains(${JSON.stringify(marker)}))${own}) | .id`,
  ])
  if (seen.trim() !== '') return false
  await run(['api', '--method', 'POST', comments, '-f', `body=${body}`])
  return true
}
