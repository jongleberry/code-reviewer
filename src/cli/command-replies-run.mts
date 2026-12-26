import { inRun } from '../review/benchmark/exec.mts'
import { PossibleSecret, checkDraft } from '../review/secrets.mts'
import type { PullTarget } from '../review/index.mts'
import type { StepModels } from '../review/models.mts'
import { judgeReplies, type Judgment } from '../review/replies/judge.mts'
import { headPaths } from './head-paths.mts'
import { checkUnposted } from '../review/draft.mts'
import { reassess, replyReviewInput } from '../review/replies/reassess.mts'
import type { RepliesRecord } from '../review/replies/report.mts'
import { newestOwnReview, UNVERIFIED, type ReplyPlan } from '../review/replies/select.mts'
import { RUN_EXIT } from '../run/output.mts'
import type { RunEnv } from '../run/command.mts'
import { postedRunDirFor } from '../run/run-dir.mts'
import { saveHeldReplies } from './command-replies-held.mts'
import { line, type RepliesLine } from './command-replies-line.mts'
import { saveUnverified } from './command-replies-unverified.mts'
import { replyText, applyWrites, recordCost } from './command-replies-write.mts'
import type { ReviewDeps } from './deps.mts'

export type Assessment = {
  deps: ReviewDeps
  pull: PullTarget
  plan: ReplyPlan & { paths?: Set<string> }
  trusted: ReadonlySet<string>
  models: StepModels
  /** The breaking-change rule the judging call quotes. */
  rule: string
  env: RunEnv
  /** Why nothing may be written; empty when this run writes. */
  held: string[]
}

/** Why the writes must not go ahead any more: the head moved, or another run's review landed. */
async function moved(run: Assessment): Promise<string | undefined> {
  const { deps, pull, plan, trusted } = run
  if ((await deps.createIo(pull).headSha()) !== plan.headSha) {
    return 'the head moved while the replies were judged; a follow-up review reads them'
  }
  const now = await deps.createAnswerIo(pull).conversation(trusted)
  return newestOwnReview(now, trusted) === plan.reviewId
    ? undefined
    : 'a newer review by this reviewer landed while the replies were judged; run replies again'
}

/**
 * Judges the author's replies, derives the verdict again, and either holds the result or writes
 * it: once the head and the newest review are checked again, the review, the thread replies and
 * the resolved threads.
 */
export async function assessReplies(run: Assessment): Promise<RepliesLine> {
  const { deps, pull, plan, held } = run
  const base = { repo: pull.repo, pr: pull.pr }
  // The report belongs to the head that was reviewed, even if the pull request has moved.
  const runDir = postedRunDirFor(deps, pull.repo, pull.pr, plan.reviewedSha)
  const judged = await judgeReplies(plan.candidates, run.rule, {
    models: run.models,
    exec: inRun(deps.exec, runDir),
    cwd: run.env.tmp,
    sinceFiles: plan.sinceFiles,
  })
  const judgments = judged.judgments.filter((judgment) => judgment.unverified !== true)
  const unverified = judged.judgments.filter((judgment) => judgment.unverified === true)
  const where = {
    ...base,
    dropped: plan.dropped,
    unjudged: [...plan.unjudged, ...unverified.map(({ thread }) => ({ thread, why: UNVERIFIED }))],
    headSha: plan.headSha,
    costUsd: judged.usage?.costUsd ?? null,
  }

  if (judged.error !== undefined) {
    const problems = recordCost(deps, runDir, undefined, judged)
    return line({
      ...where,
      ran: judged.ran,
      attention: problems,
      outcome: 'error',
      exitCode: RUN_EXIT.failed,
      reason: `the replies step failed, so nothing was written to GitHub: ${judged.error}`,
    })
  }
  const unchecked = new Set(unverified.map(({ thread }) => thread))
  const saved = saveUnverified(
    deps,
    runDir,
    Object.fromEntries(
      plan.candidates
        .filter(({ thread }) => unchecked.has(thread))
        .map(({ thread, replies }) => [thread, replies]),
    ),
  )
  const result = reassess(plan, judgments)
  const count = (outcome: Judgment['outcome']) =>
    judgments.filter((judgment) => judgment.outcome === outcome).length
  const verdictAfter = result.changes ? result.after : plan.posted
  const record: RepliesRecord = {
    at: deps.tracker().now().toISOString(),
    settled: count('settled'),
    downgraded: count('downgraded'),
    open: count('open'),
    verdictBefore: plan.posted,
    verdictAfter,
    posted: false,
    costUsd: where.costUsd,
  }
  // Every reply claimed a fix that cannot be checked here: a follow-up review reads them.
  if (judgments.length === 0 && unverified.length > 0 && !result.changes) {
    return line({
      ...where,
      reason: 'reply assessment incomplete',
      attention: [...saved, ...recordCost(deps, runDir, record, judged)],
    })
  }
  const notes = [
    ...saved,
    ...(result.refused === undefined ? [] : [`the verdict was kept: ${result.refused}`]),
  ]
  const summary = {
    ...where,
    verdictBefore: plan.posted,
    verdictAfter,
    judged: judgments.map(({ thread, outcome, severity, why }) => ({
      thread,
      outcome,
      severity,
      why,
    })),
  }
  let written
  try {
    const replies = judgments.map((judgment, i) => ({
      source: `reply ${i + 1}`,
      text: replyText(judgment),
    }))
    const paths = plan.paths ?? (await headPaths(deps, pull.repo, plan.headSha))
    const files = await deps
      .createIo(pull)
      .listFiles(plan.headSha)
      .catch(() => [])
    for (const file of files) paths.add(file.filename)
    if (result.changes) {
      const input = replyReviewInput(plan, result, judgments)
      checkUnposted(input, plan.headSha, [], paths, replies)
    } else checkDraft(replies, paths)
    if (held.length > 0) {
      const problems = recordCost(deps, runDir, record, judged)
      return line({
        ...summary,
        outcome: 'held',
        exitCode: RUN_EXIT.held,
        reason: 'nothing was written',
        attention: [...held, ...notes, ...problems],
        applyCommand: `code-reviewer replies --repo ${pull.repo} --pr ${pull.pr}`,
      })
    }
    const stale = await moved(run)
    if (stale !== undefined) {
      const problems = recordCost(deps, runDir, record, judged)
      return line({
        ...where,
        reason: stale,
        attention: [...notes, ...problems],
      })
    }
    written = await applyWrites(deps, pull, plan, judgments, result, paths)
  } catch (error) {
    if (!(error instanceof PossibleSecret)) throw error
    const problems = recordCost(deps, runDir, record, judged)
    const reason = saveHeldReplies(runDir, judgments, error)
    return line({
      ...where,
      outcome: 'held',
      exitCode: RUN_EXIT.held,
      reason,
      attention: [...held, ...notes, reason, ...problems],
    })
  }
  const problems = recordCost(
    deps,
    runDir,
    { ...record, verdictAfter: written.verdictAfter, posted: written.review !== undefined },
    judged,
  )
  return line({
    ...summary,
    verdictAfter: written.verdictAfter,
    outcome: 'applied',
    exitCode: RUN_EXIT.posted,
    reviewUrl: written.review?.url ?? null,
    event: written.review?.event ?? null,
    replied: written.replied,
    resolved: written.resolved,
    attention: [...notes, ...written.problems, ...problems],
  })
}
