import { claimReplies, releaseReplies } from '../review/index.mts'
import { parseModelOverrides } from '../review/model-overrides.mts'
import { resolveModels } from '../review/models-settings.mts'
import { breakingChangeRule } from '../review/replies/judge.mts'
import { reassess } from '../review/replies/reassess.mts'
import { headMoved, newestOwnReview, planReplies } from '../review/replies/select.mts'
import { RUN_EXIT, type RunExit } from '../run/output.mts'
import { checkPreconditions, parseFlags, Precondition } from '../run/preflight.mts'
import { defaultRunEnv, type RunEnv } from '../run/command.mts'
import { postedRunDirFor } from '../run/run-dir.mts'
import { line, type RepliesLine } from './command-replies-line.mts'
import { saveSinceContext } from './command-replies-others.mts'
import { assessReplies } from './command-replies-run.mts'
import { withSinceDiffs } from './command-replies-since.mts'
import { readUnverified } from './command-replies-unverified.mts'
import { LOCAL_LOGIN, message, ReviewPostFailed } from './command-replies-write.mts'
import type { ReviewDeps } from './deps.mts'
import { labelsFor } from './review-settings.mts'

export type RepliesValues = {
  repo?: string[] | undefined
  pr?: string | undefined
  post?: string | undefined
  model?: string[] | undefined
}

/**
 * `code-reviewer replies`: re-assesses this reviewer's newest review of a pull request from the
 * author's new replies on its finding threads, in one model call with no tools. Settled findings
 * leave the findings, lowered ones keep a lower severity, and the verdict is derived again; a
 * lower verdict goes out as a new review of the same head. When the head moved since that review,
 * a thread with a new author reply is judged against the new head with the diff since the reviewed
 * commit, and only the threads are answered or resolved: no review, verdict, approval or label
 * follows, because the new commits were not reviewed as a whole. A follow-up review is the only
 * path to a verdict on the new head.
 */
export async function repliesCommand(
  values: RepliesValues,
  deps: ReviewDeps,
  env: RunEnv = defaultRunEnv(),
): Promise<RepliesLine> {
  const { pull, post } = parseFlags(values)
  const base = { repo: pull.repo, pr: pull.pr }
  await checkPreconditions(deps, pull.repo)
  const io = deps.createIo(pull)
  const trusted = await io.trustedAuthors()
  if (trusted.size === 0) throw new Precondition('the reviewer identity is unknown.')
  const names = await labelsFor(deps, pull.repo)
  const labels = await deps.createLabelIo(pull).labels()
  const busy = [names.requested, names.processing, names.held].filter((name) =>
    labels.includes(name),
  )
  if (busy.length > 0) {
    return line({
      ...base,
      reason: `the pull request carries ${busy.join(', ')}; a review reads the replies itself`,
    })
  }
  const answers = deps.createAnswerIo(pull)
  const conversation = await answers.conversation(trusted, { includeResolved: true })
  const planned = planReplies(conversation, trusted, (reviewedSha) =>
    readUnverified(deps, postedRunDirFor(deps, pull.repo, pull.pr, reviewedSha)),
  )
  const read = { ...base, dropped: planned.dropped ?? [], unjudged: planned.unjudged ?? [] }
  if ('noop' in planned) return line({ ...read, reason: planned.noop })
  // Nothing new to judge: only a verdict the answered questions already lower is written.
  if (planned.candidates.length === 0 && !reassess(planned, []).changes) {
    return line({
      ...read,
      headSha: planned.headSha,
      reason: 'no thread has a new reply by the pull request author',
    })
  }
  const plan = headMoved(planned) ? await withSinceDiffs(deps, pull.repo, planned, env) : planned
  if ('noop' in plan) return line({ ...read, headSha: planned.headSha, reason: plan.noop })
  saveSinceContext(postedRunDirFor(deps, pull.repo, pull.pr, plan.reviewedSha), plan)
  const rule = breakingChangeRule(deps.references())
  if (rule === undefined) {
    throw new Precondition('the breaking-change rule is no longer in verifier.md.')
  }
  const models = resolveModels(deps.configs(), pull.repo, parseModelOverrides(values.model ?? []))
  const run = {
    deps,
    pull,
    plan,
    trusted,
    models: { plan: models.plan },
    rule,
    env,
    held: post === 'hold' ? ['--post hold'] : [],
  }
  // A held run writes nothing, so it takes no claim. A run that writes holds the in-progress label
  // until it is done, however it ends, so two runs, or a run and a review, do not write together.
  if (run.held.length > 0) return assessReplies(run)
  const labelIo = deps.createLabelIo(pull)
  const claim = await claimReplies(labelIo, names, {
    reviewedSince: async () =>
      newestOwnReview(await answers.conversation(trusted), trusted) !== plan.reviewId,
  })
  if (!claim.claimed) {
    return line({ ...read, headSha: plan.headSha, reason: `not claimed: ${claim.reason}` })
  }
  let result: RepliesLine
  try {
    result = await assessReplies(run)
  } catch (error) {
    await releaseReplies(labelIo, names).catch(() => undefined)
    throw error
  }
  const problem = await releaseReplies(labelIo, names).then(
    () => undefined,
    (error: unknown) => `could not release the claim: ${message(error)}`,
  )
  const attention = [...result.attention]
  // Every applied judgment attempts a reply, even when none of the writes succeed.
  const attemptedReply =
    result.outcome === 'applied' && (result.judged.length > 0 || result.reviewUrl !== null)
  if ((attemptedReply || problem !== undefined) && deps.authMode() === 'gh') {
    attention.push(LOCAL_LOGIN)
  }
  if (problem !== undefined) attention.push(problem)
  return { ...result, attention }
}

/** Runs `repliesCommand`, turning a failure into an error line with an exit code. */
async function repliesLine(values: RepliesValues, deps: ReviewDeps): Promise<RepliesLine> {
  try {
    return await repliesCommand(values, deps)
  } catch (error) {
    const code = error instanceof Precondition ? RUN_EXIT.precondition : RUN_EXIT.failed
    // Only a failed write names the identity; a failure before writing says nothing about it.
    const local = error instanceof ReviewPostFailed && deps.authMode() === 'gh'
    return line({
      outcome: 'error',
      exitCode: code,
      reason: message(error),
      attention: local ? [LOCAL_LOGIN] : [],
    })
  }
}

/** Runs `repliesLine` and prints it. */
export async function runRepliesCommand(values: RepliesValues, deps: ReviewDeps): Promise<RunExit> {
  const result = await repliesLine(values, deps)
  process.stdout.write(`${JSON.stringify(result)}\n`)
  return result.exitCode
}
