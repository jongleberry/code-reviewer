import { parseArgs } from 'node:util'

import type { TrustedAuthors } from '../review/trust.mts'
import type { PullTarget } from '../review/index.mts'
import { requireApp } from './command-auth.mts'
import { requireValidConfig } from './config-check.mts'
import { writeRequeue, clearRequeue } from '../review/requeue-record.mts'
import type { ReviewDeps } from './deps.mts'
import { botReviewState, readPull } from './final-review-read.mts'
import { parsePullRef } from './final-review-ref.mts'
import { labelsFor } from './review-settings.mts'

export const FINAL_REVIEW_USAGE =
  'code-reviewer final-review (request|withdraw|status) PR... [--repo owner/name] [--json]'

type Action = 'request' | 'withdraw' | 'status'

type Outcome =
  | 'requested'
  | 're-requested'
  | 'already-reviewed'
  | 'dismissed'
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
  // The requester labels, not the App: the person or orchestrator asks, as a manual call would.
  const io = deps.createLoginLabelIo(target)
  if (action === 'withdraw') {
    await io.remove(requested)
    return { pr, outcome: 'withdrawn', message: `${pr} withdrawn` }
  }
  const pull = await readPull(deps, target)
  const head = pull.headRefOid
  const labelOn = pull.labels.nodes.some(({ name }) => name === requested)
  const reviewState = botReviewState(pull, trusted, head, deps.authMode() === 'app')
  const read = { headSha: head, labelOn, ...(reviewState === undefined ? {} : { reviewState }) }
  if (action === 'status') {
    const text = `${pr} head ${head} label ${labelOn ? 'on' : 'off'} reviewed ${reviewState ?? 'no'}`
    return { pr, outcome: 'status', message: text, ...read }
  }
  if (pull.state !== 'OPEN') {
    const outcome = pull.state === 'MERGED' ? 'merged' : 'closed'
    return { pr, outcome, message: `${pr} skipped, ${outcome}`, ...read }
  }
  if (reviewState === 'DISMISSED') {
    // `run` still reads a dismissed review's marker as covering the head, so a request is declined.
    const message = `${pr} dismissed ${head}; a fresh review of this head needs a forced run`
    return { pr, outcome: 'dismissed', message, ...read }
  }
  if (reviewState !== undefined) {
    const message = `${pr} already reviewed ${head} (${reviewState})`
    return { pr, outcome: 'already-reviewed', message, ...read }
  }
  // A label that is already on fires no event when added again, so drop it first.
  if (labelOn) await io.remove(requested)
  // Under the `gh` login this reviewer's own login labels, and `wait` drops its own label events
  // unless a record lets one through. A null head: the event's head is the one to review.
  const record = deps.authMode() === 'gh'
  if (record) writeRequeue(deps.tracker(), target, null)
  await io.add([requested]).catch((error: unknown) => {
    if (record) clearRequeue(deps.tracker(), target)
    throw error
  })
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
  // The same configuration check as the other commands: a bad file stops the command, naming it.
  for (const repo of new Set(targets.map((target) => target.repo))) {
    await requireValidConfig(deps, repo)
  }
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
