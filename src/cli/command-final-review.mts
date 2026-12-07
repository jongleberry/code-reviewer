import { parseArgs } from 'node:util'

import { splitRepo } from '../gh-cli/index.mts'
import { isTrustedAuthor, type TrustedAuthors } from '../review/trust.mts'
import type { PullTarget } from '../review/index.mts'
import { requireApp } from './command-auth.mts'
import type { ReviewDeps } from './deps.mts'
import { parsePullRef } from './final-review-ref.mts'
import { labelsFor } from './review-settings.mts'

export const FINAL_REVIEW_USAGE =
  'code-reviewer final-review (request|withdraw|status) PR... [--repo owner/name] [--json]'

type Action = 'request' | 'withdraw' | 'status'

type Outcome =
  | 'requested'
  | 're-requested'
  | 'already-reviewed'
  | 'closed'
  | 'merged'
  | 'withdrawn'
  | 'status'
  | 'error'

/** One pull request's result; `message` is its output line. */
export type FinalReviewResult = {
  pr: string
  outcome: Outcome
  message: string
  headSha?: string
  labelOn?: boolean
  /** The bot's newest review state on the head; absent when it has none. */
  reviewState?: string
}

type PullRead = {
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  headRefOid: string
  labels: { nodes: Array<{ name: string }> }
  reviews: {
    nodes: Array<{
      state: string
      author: { login: string } | null
      commit: { oid: string } | null
    }>
  }
}

const QUERY = `query($owner: String!, $name: String!, $pr: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $pr) {
      state
      headRefOid
      labels(first: 100) { nodes { name } }
      reviews(last: 100) { nodes { state author { login } commit { oid } } }
    }
  }
}`

/** The head, labels and reviews of one pull request, in one GraphQL call. */
async function readPull(deps: ReviewDeps, target: PullTarget): Promise<PullRead> {
  const { owner, name } = splitRepo(target.repo)
  const out = await deps.runner(
    owner,
    name,
  )([
    'api',
    'graphql',
    '-f',
    `query=${QUERY}`,
    '-f',
    `owner=${owner}`,
    '-f',
    `name=${name}`,
    '-F',
    `pr=${target.pr}`,
  ])
  const found = (
    JSON.parse(out) as { data?: { repository?: { pullRequest?: PullRead | null } | null } }
  ).data?.repository?.pullRequest
  if (found === undefined || found === null) throw new Error('pull request not found.')
  return found
}

/** The state of the newest review by the reviewer's own identity on `head`; undefined when there is none. */
function botReviewState(pull: PullRead, trusted: TrustedAuthors, head: string): string | undefined {
  return pull.reviews.nodes
    .filter(
      (review) =>
        review.state !== 'PENDING' &&
        // Dismissing the bot's review is how a person asks for a fresh one.
        review.state !== 'DISMISSED' &&
        review.commit?.oid.toLowerCase() === head.toLowerCase() &&
        isTrustedAuthor(review.author?.login, trusted),
    )
    .at(-1)?.state
}

function label(target: PullTarget): string {
  return `${target.repo}#${target.pr}`
}

async function handle(
  action: Action,
  target: PullTarget,
  deps: ReviewDeps,
  trusted: TrustedAuthors,
): Promise<FinalReviewResult> {
  const pr = label(target)
  const requested = (await labelsFor(deps, target.repo)).requested
  const io = deps.createLabelIo(target)
  if (action === 'withdraw') {
    await io.remove(requested)
    return { pr, outcome: 'withdrawn', message: `${pr} withdrawn` }
  }
  const pull = await readPull(deps, target)
  const head = pull.headRefOid
  const labelOn = pull.labels.nodes.some(({ name }) => name === requested)
  const reviewState = botReviewState(pull, trusted, head)
  const read = { headSha: head, labelOn, ...(reviewState === undefined ? {} : { reviewState }) }
  if (action === 'status') {
    const text = `${pr} head ${head} label ${labelOn ? 'on' : 'off'} reviewed ${reviewState ?? 'no'}`
    return { pr, outcome: 'status', message: text, ...read }
  }
  if (pull.state !== 'OPEN') {
    const outcome = pull.state === 'MERGED' ? 'merged' : 'closed'
    return { pr, outcome, message: `${pr} skipped, ${outcome}`, ...read }
  }
  if (reviewState !== undefined) {
    const message = `${pr} already reviewed ${head} (${reviewState})`
    return { pr, outcome: 'already-reviewed', message, ...read }
  }
  // A label that is already on fires no event when added again, so drop it first.
  if (labelOn) await io.remove(requested)
  await io.add([requested])
  const outcome = labelOn ? 're-requested' : 'requested'
  return { pr, outcome, message: `${pr} ${outcome}`, ...read }
}

/**
 * `code-reviewer final-review request|withdraw|status PR...`: asks for, withdraws or reads the
 * bot's final review of many pull requests in one call. Each pull request is handled on its own;
 * the exit code is 1 when any failed, after the rest were processed.
 */
export async function runFinalReviewCommand(args: string[], deps: ReviewDeps): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    strict: true,
    allowPositionals: true,
    options: { repo: { type: 'string' }, json: { type: 'boolean' } },
  })
  const [action, ...refs] = positionals
  if (action !== 'request' && action !== 'withdraw' && action !== 'status') {
    throw new Error(`usage: ${FINAL_REVIEW_USAGE}`)
  }
  if (refs.length === 0) throw new Error(`give at least one pull request. ${FINAL_REVIEW_USAGE}`)
  const parsed = refs.map((ref) => {
    try {
      return { ref, target: parsePullRef(ref, values.repo) }
    } catch (error) {
      return { ref, error: (error as Error).message }
    }
  })
  const targets = parsed.flatMap((entry) => (entry.target === undefined ? [] : [entry.target]))
  await requireApp({ repo: targets.map((target) => target.repo) }, deps, action !== 'withdraw')
  let trusted: TrustedAuthors = new Set()
  if (action !== 'withdraw' && targets[0] !== undefined) {
    trusted = await deps.createIo(targets[0]).trustedAuthors()
    if (trusted.size === 0) throw new Error('the reviewer identity is unknown.')
  }
  const results = await Promise.all(
    parsed.map(async (entry): Promise<FinalReviewResult> => {
      if (entry.target === undefined) {
        return { pr: entry.ref, outcome: 'error', message: `${entry.ref} error: ${entry.error}` }
      }
      try {
        return await handle(action, entry.target, deps, trusted)
      } catch (error) {
        const reason = (error as Error).message
        return {
          pr: label(entry.target),
          outcome: 'error',
          message: `${label(entry.target)} error: ${reason}`,
        }
      }
    }),
  )
  process.stdout.write(
    values.json === true
      ? `${JSON.stringify(results, null, 2)}\n`
      : `${results.map((result) => result.message).join('\n')}\n`,
  )
  return results.some((result) => result.outcome === 'error') ? 1 : 0
}
