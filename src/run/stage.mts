import { maskSecrets } from '../review/secrets.mts'
import { join } from 'node:path'

import { reviewCommand } from '../cli/command-review.mts'
import type { ReviewDeps } from '../cli/deps.mts'
import { HeadMovedError, throwIfMoved } from '../review/head-moved.mts'
import { resolveRun } from '../review/index.mts'
import { runFacts } from './facts.mts'
import { holdAtCeiling, holdDiffTooLarge } from './ceiling-hold.mts'
import { failedLine, notifyLines, reviewFields } from './stage-fields.mts'
import { parkFailed } from './park.mts'
import { release, postText, worthALook, writeExplain } from './finish.mts'
import { decide, recordHeld, postOrHold } from './decide.mts'
import { resetRunDir } from './released.mts'
import { reserveRunDir, runDirFor } from './run-dir.mts'
import { RUN_EXIT, runLine, type RunLine } from './output.mts'
import { requestedPoints } from './request-focus.mts'
import type { Preflight, RunFlags } from './preflight.mts'
import type { Tree } from './tree.mts'

export type Stage = {
  flags: RunFlags
  /** The read-only preflight of a pull request that is free to review. */
  pre: Extract<Preflight, { names: unknown }>
  deps: ReviewDeps
  tree: Tree
  clones: string | undefined
  jobs: string | undefined
  model: string[] | undefined
  /** `--max-cost` and `--quiet`, handed to `review` as given. */
  limits: { 'max-cost': string | undefined; quiet: boolean | undefined }
  effort: string | undefined
  signal: AbortSignal
  /** What every line of this run carries. */
  base: Partial<RunLine>
  /** This run already holds the claim (a follow-up of a head that moved): nothing is claimed anew. */
  ownClaim: boolean
}

/** What `post` says when a review may have landed but the read-back could not show it. */
const MAY_HAVE_POSTED = /may have posted|is not on the pull request/u

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The review exists and the claim is held: decide, then post or hold. Any failure releases the claim. */
export async function finish(
  stage: Stage,
  out: string,
  summary: Record<string, unknown>,
  requestProblems: readonly string[],
): Promise<RunLine> {
  const { deps, flags, pre, signal } = stage
  const { pull } = flags
  const input = join(out, 'review.json')
  const command = postText(pull, pre.headSha, out, stage.clones)
  try {
    const facts = runFacts(out)
    const values = { 'head-sha': pre.headSha, input }
    const target = await deps.targetConfig(pull.repo)
    const settings = resolveRun(deps.configs(), pull.repo, target.config)
    const { held, attention, released } = decide(deps, stage.flags, facts, settings)
    signal.throwIfAborted()
    const fields = reviewFields(stage.base, summary, facts)
    const problems = [...requestProblems, ...facts.partial, ...facts.truncated]
    const warnings = flags.post === 'hold' ? problems : requestProblems
    const notes = [...attention, ...notifyLines(facts), ...warnings]
    // Not in `attention`: a stale config key is not a reason to look at this review.
    const removedKeys = settings.removed.map((key) => `${key}: removed setting, ignored; delete it`)
    const result = await postOrHold(deps, pull, values, held, stage.tree.path)
    if (!('outcome' in result)) {
      const { secret } = result
      if (held.length) recordHeld(deps, out, held, facts.reviewId)
      const reasons = held.map(({ rule, why }) => maskSecrets(`${rule}: ${why}`))
      if (secret) reasons.push(secret.message)
      const leftover = await release(pull, deps, 'hold', {
        reason: reasons.join('; '),
        headSha: pre.headSha,
      })
      const explain = writeExplain(deps, out, secret?.matches)
      const extra = [leftover, explain.problem].filter((p) => p !== undefined)
      return runLine('held', RUN_EXIT.held, {
        ...fields,
        friction: facts.friction.map((row) => ({ ...row, what: maskSecrets(row.what) })),
        held: [...held.map(({ rule }) => rule), ...(secret ? ['possible-secret'] : [])],
        reason: secret?.message ?? null,
        released,
        explainPath: explain.path,
        postCommand: command,
        problems: [...problems, ...extra, ...removedKeys].map((text) => maskSecrets(text)),
        attention: [...new Set([...reasons, ...notes, ...extra])].map((text) => maskSecrets(text)),
      })
    }
    const { outcome, printed, checkProblem } = result
    const explain = writeExplain(deps, out)
    const tracked = (printed as { trackerProblem?: string }).trackerProblem
    // The labels moved, so an unconfirmed read-back is only a warning.
    const unconfirmed = outcome.confirmed
      ? []
      : ['the review was not confirmed on the pull request']
    // The review is out, but its check is not completed, so `status` and `claim` do not see it as
    // finished; `post` again completes the check without posting twice.
    const extra = [tracked, explain.problem, ...unconfirmed, checkProblem].filter(
      (p) => p !== undefined,
    )
    const identity = deps.authMode() === 'gh' ? ['calls use the local gh login'] : []
    return runLine('posted', RUN_EXIT.posted, {
      ...fields,
      released,
      verdict: outcome.verdict,
      event: outcome.event,
      reviewUrl: outcome.urls[0] as string,
      reviewIds: outcome.reviewIds,
      explainPath: explain.path,
      postCommand: checkProblem === undefined ? null : command,
      problems: [...problems, ...extra, ...removedKeys],
      attention: [...new Set([...identity, ...notes, ...extra, ...worthALook(outcome)])],
    })
  } catch (error) {
    if (error instanceof HeadMovedError) throw error // `run` reviews the new head
    const why = { reason: message(error), headSha: pre.headSha }
    const leftover = await release(pull, deps, 'drop', why)
    // `post` throws this when a part may have landed and the read-back could not say. The claim
    // is still released, without a requeue; the unposted review in `runDir` keeps a later run a
    // no-op, so nothing reviews this head again. The post command is withheld until a human looks.
    const unsure = MAY_HAVE_POSTED.test(message(error))
    const reason = unsure
      ? `the review may or may not have posted; look at the pull request before posting again: ${message(error)}`
      : `the review is ready but was not posted: ${message(error)}`
    const problems = leftover === undefined ? [] : [leftover]
    return runLine('error', RUN_EXIT.failed, {
      ...stage.base,
      reason,
      postCommand: unsure ? null : command,
      problems,
      attention: [reason, ...problems],
    })
  }
}

/** Claims through `review`, runs it, and hands a finished review to `finish`. */
export async function reviewStage(stage: Stage): Promise<RunLine> {
  const { deps, flags, pre, tree, signal } = stage
  const { pull } = flags
  const named = runDirFor(deps, pull.repo, pull.pr, pre.headSha, pre.description, pre.rerun)
  // A head's own directory resets by design; a changed description's is new and empty.
  const out = pre.description === undefined ? named : reserveRunDir(named)
  if (pre.description === undefined) resetRunDir(out)
  const { names, labels } = pre
  const { focus, problems: requestProblems } = await requestedPoints(deps, pull, pre, flags.focus)
  const base = { ...stage.base, runDir: out }
  // The label state machine stays the one source of truth: a request without a label gets one.
  if (!labels.includes(names.requested) && !labels.includes(names.processing)) {
    await deps.createLabelIo(pull).add([names.requested])
  }
  const abortable: ReviewDeps = {
    ...deps,
    exec: (command, args, options) => deps.exec(command, args, { ...options, signal }),
  }
  const { ok, summary } = await reviewCommand(
    {
      out,
      tree: tree.path,
      force: flags.force,
      ownClaim: stage.ownClaim,
      retry: { hold: flags.post === 'hold' },
      keepClaimOnMove: true,
      headSha: pre.headSha,
      ...(stage.clones === undefined ? {} : { clones: stage.clones }),
      ...(stage.jobs === undefined ? {} : { jobs: stage.jobs }),
      ...(stage.model === undefined ? {} : { model: stage.model }),
      ...(stage.limits['max-cost'] === undefined ? {} : { 'max-cost': stage.limits['max-cost'] }),
      ...(stage.limits.quiet === undefined ? {} : { quiet: stage.limits.quiet }),
      ...(stage.effort === undefined ? {} : { effort: stage.effort }),
      ...(focus === undefined ? {} : { focusPoints: focus }),
    },
    pull,
    abortable,
  )
  throwIfMoved(ok, summary, pre.headSha)
  if (summary.claimed === false) {
    return runLine('noop', RUN_EXIT.noop, { ...base, reason: summary.reason as string })
  }
  if (!ok && summary.costCeilingReached === true) return holdAtCeiling(pull, deps, base, summary)
  if (!ok && summary.diffTooLarge === true) return holdDiffTooLarge(pull, deps, base, summary)
  if (!ok)
    return parkFailed(failedLine(base, summary, deps.tracker()), pull, names, deps, flags.post)
  if (summary.review === null) {
    // A skip plan already posted its skip review and closed the labels.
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
  return finish({ ...stage, base }, out, summary, requestProblems)
}
