import { maskSecrets, type DraftText } from '../review/secrets.mts'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { ClaimRetry } from '../review/requeue-record.mts'
import type { RunFlags } from './preflight.mts'
import type { PostOutcome, PullTarget } from '../review/index.mts'
import { abortCommand } from '../cli/command-loop.mts'
import { explainCommand } from '../cli/command-tracker.mts'
import type { ReviewDeps } from '../cli/deps.mts'
import { HeadMovedError } from '../review/head-moved.mts'
import { RUN_EXIT, runLine, type RunLine } from './output.mts'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

function quote(text: string): string {
  return /^[\w./:=@-]+$/u.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`
}

function skipText(pull: PullTarget, headSha: string, reason: string): string {
  return `code-reviewer skip --repo ${pull.repo} --pr ${pull.pr} --head-sha ${headSha} --reason ${quote(reason)}`
}

/** The command a human runs to post the review a run left in `runDir`. */
export function postText(
  pull: PullTarget,
  headSha: string,
  runDir: string,
  clones?: string,
): string {
  const root = clones === undefined ? '' : ` --clones ${quote(clones)}`
  const input = quote(join(runDir, 'review.json'))
  return `code-reviewer post --repo ${pull.repo} --pr ${pull.pr} --head-sha ${headSha} --input ${input}${root}`
}

/**
 * Drops the in-progress label. `hold` sets the held label, so a review waiting for a person stays
 * visible in `queue` but no machine claims it; a request label would be read as a fresh request.
 * `why` is what the check run says, on the head the run claimed. Returns a problem when the labels
 * could not be changed or the check run could not be completed.
 */
export async function release(
  pull: PullTarget,
  deps: ReviewDeps,
  how: 'hold' | 'drop' | 'requeue',
  why: {
    reason: string
    headSha: string | null | undefined
    retry?: ClaimRetry
    recordHead?: string | null | undefined
  },
): Promise<string | undefined> {
  try {
    const { checkRun } = await abortCommand(
      {
        hold: how === 'hold',
        requeue: how === 'requeue',
        reason: why.reason,
        recordHead: why.recordHead,
        ...(why.retry && { retry: why.retry }),
        ...(why.headSha == null ? {} : { headSha: why.headSha }),
      },
      () => pull,
      deps,
    )
    return checkRun.status === 'failed'
      ? `the labels were released, but the check run was not completed: ${checkRun.error}`
      : undefined
  } catch (error) {
    return `could not release the claim: ${message(error)}`
  }
}

/** Writes the explainer beside the run's files; a failure is a problem, not a failed run. */
export function writeExplain(
  deps: ReviewDeps,
  runDir: string,
  matches: DraftText[] = [],
): { path: string | null; problem?: string } {
  try {
    const path = join(runDir, 'explain.md')
    const sections = matches.map(
      ({ source, text }) => `\n\n### Possible secret in ${source}\n\n${text}`,
    )
    const markdown = explainCommand({ run: runDir }, deps.tracker()) + sections.join('')
    writeFileSync(path, maskSecrets(markdown))
    return { path }
  } catch (error) {
    return { path: null, problem: `could not write the explainer: ${message(error)}` }
  }
}

/**
 * The post warnings a person should look at. Wording warnings are for whoever tunes the reviewer,
 * not a reason to open this pull request, so they stay out of `attention`.
 */
export function worthALook(outcome: Pick<PostOutcome, 'warnings' | 'textWarnings'>): string[] {
  return outcome.warnings.filter((warning) => !outcome.textWarnings.includes(warning))
}

/**
 * The line for a follow-up that could not go on: the claim is released with the request put back,
 * not dropped, because the new head is known to be unreviewed and nothing else would offer it. The
 * reason says why, so the loop sees it.
 */
export async function requeueLine(
  { pull, post, focus }: RunFlags,
  deps: ReviewDeps,
  base: Partial<RunLine>,
  error: unknown,
  what: string,
): Promise<RunLine> {
  // The record names a head only when the head moved; any other failure is a request to retry.
  const recordHead = error instanceof HeadMovedError ? base.headSha : undefined
  const why = { reason: message(error), headSha: base.headSha }
  const retry = { hold: post === 'hold', focusPoints: focus }
  const leftover = await release(pull, deps, 'requeue', { ...why, recordHead, retry })
  const reason = `${what}; the request is back for the next pass: ${why.reason}`
  const problems = leftover === undefined ? [] : [leftover]
  return runLine('error', RUN_EXIT.failed, {
    ...base,
    reason,
    problems,
    attention: [reason, ...problems],
  })
}

export async function finishSkip(
  pull: PullTarget,
  deps: ReviewDeps,
  base: Partial<RunLine> & Pick<RunLine, 'problems'>,
  headSha: string,
  heldSkipReason: unknown,
): Promise<RunLine> {
  if (typeof heldSkipReason === 'string') {
    const reason = 'Skip review held by --post hold. Run the skip command to post it on this head.'
    const problem = await release(pull, deps, 'hold', { reason, headSha })
    const problems = [problem]
      .filter((entry) => entry !== undefined)
      .map((entry) => maskSecrets(entry))
    return runLine('held', RUN_EXIT.held, {
      ...base,
      mode: 'skip',
      costUsd: 0,
      held: ['post-hold'],
      reason,
      postCommand: skipText(pull, headSha, maskSecrets(heldSkipReason)),
      problems: [...problems, ...base.problems],
      attention: [reason, ...problems],
    })
  }
  // Automatic skips already posted the review and closed the labels.
  const identity = deps.authMode() === 'gh' ? ['calls use the local gh login'] : []
  return runLine('posted', RUN_EXIT.posted, {
    ...base,
    verdict: 'Skipped',
    attention: identity,
    mode: 'skip',
    costUsd: 0,
    reason: 'the plan skipped this pull request',
  })
}
