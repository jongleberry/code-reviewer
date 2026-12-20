import { statSync } from 'node:fs'
import { join } from 'node:path'

import { splitRepo } from '../gh-cli/index.mts'
import { resolveThreads, type PullTarget } from '../review/index.mts'
import type { Judgment, judgeReplies } from '../review/replies/judge.mts'
import { replyMarker } from '../review/replies/marker.mts'
import { reassess, replyReviewInput, type Reassessment } from '../review/replies/reassess.mts'
import { withReplies, type RepliesRecord } from '../review/replies/report.mts'
import type { ReplyPlan } from '../review/replies/select.mts'
import { renderReport } from '../review/run/report-render.mts'
import type { ReportData } from '../review/run/report.mts'
import { HeadMovedError } from '../review/head-moved.mts'
import { postPreparedReview } from './command-post.mts'
import type { ReviewDeps } from './deps.mts'

export const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** What a writer is told when its calls went out under the local `gh` login. */
export const LOCAL_LOGIN = 'calls use the local gh login'

/** The revised review could not be posted: a write that ran under the configured identity. */
export class ReviewPostFailed extends Error {
  constructor(cause: unknown) {
    super(message(cause), { cause })
    this.name = 'ReviewPostFailed'
  }
}

const WORDS: Record<Judgment['outcome'], string> = {
  settled: 'Settled',
  downgraded: 'Lowered',
  open: 'Still open',
}

/** The one-line reply in the thread, and the hidden marker that tells the next run it was judged. */
export function replyText(judgment: Judgment): string {
  const lead =
    judgment.outcome === 'downgraded'
      ? `Lowered to \`${judgment.severity}\``
      : judgment.question === true && judgment.outcome === 'settled'
        ? 'Answered'
        : WORDS[judgment.outcome]
  const marker =
    judgment.outcome === 'downgraded'
      ? replyMarker('downgraded', judgment.severity)
      : replyMarker(judgment.outcome)
  return `${lead}: ${judgment.why}\n\n${marker}`
}

/**
 * Adds this call's cost to the head's `report.json` and renders `report.md` again, and returns the
 * problems for `attention` instead of throwing. A head without a local `report.json` was reviewed
 * on another machine (its run directory may still exist and hold only transcripts), so there is
 * nothing to add to and nothing to report: the line still carries `costUsd`.
 */
export function recordCost(
  deps: ReviewDeps,
  runDir: string,
  record: RepliesRecord | undefined,
  judged: Awaited<ReturnType<typeof judgeReplies>>,
): string[] {
  const path = join(runDir, 'report.json')
  try {
    if (statSync(path, { throwIfNoEntry: false }) === undefined) return []
    const data = JSON.parse(deps.readFile(path)) as ReportData
    const next = withReplies(data, record, judged.usage, judged.ran)
    deps.writeFile(path, `${JSON.stringify(next, null, 2)}\n`)
    deps.writeFile(join(runDir, 'report.md'), renderReport(next))
    return []
  } catch (error) {
    return [`the cost was not added to ${runDir}/report.json: ${message(error)}`]
  }
}

type Write = {
  /** The verdict the pull request holds after the writes, which a failed "Answered" reply can keep from changing. */
  verdictAfter: Reassessment['after']
  review: { url: string; event: string } | undefined
  replied: string[]
  resolved: string[]
  problems: string[]
}

/**
 * Replies in the threads of judged author questions first, then posts the new review when the
 * verdict changed, then replies in the other judged threads and resolves the settled ones. The
 * review resolves the answered questions' threads, so their "Answered" reply, which marks them
 * settled for the next review, is written before it, and a question whose reply failed stays open; a failed reply or resolve is a problem, never
 * an error. A failed post leaves the other threads unwritten, so the command can be run again.
 */
export async function applyWrites(
  deps: ReviewDeps,
  pull: PullTarget,
  plan: ReplyPlan,
  judgments: readonly Judgment[],
  result: Reassessment,
  paths: Set<string>,
): Promise<Write> {
  const out: Write = {
    verdictAfter: result.changes ? result.after : plan.posted,
    review: undefined,
    replied: [],
    resolved: [],
    problems: [],
  }
  const io = deps.createIo(pull)
  const answers = deps.createAnswerIo(pull, paths)
  const { owner, name } = splitRepo(pull.repo)
  const replyIn = async (judgment: Judgment): Promise<boolean> => {
    try {
      await answers.reply(judgment.thread, replyText(judgment))
      out.replied.push(judgment.thread)
      return true
    } catch (error) {
      out.problems.push(`no reply in thread ${judgment.thread}: ${message(error)}`)
      return false
    }
  }
  const wrote = new Map<string, boolean>()
  if (result.changes) {
    for (const judgment of judgments) {
      if (judgment.question === true) wrote.set(judgment.thread, await replyIn(judgment))
    }
    // A question whose "Answered" write failed stays open, with its thread, so a rerun judges it again.
    const kept = judgments.filter((judgment) => wrote.get(judgment.thread) !== false)
    const next = kept.length === judgments.length ? result : reassess(plan, kept)
    out.verdictAfter = next.changes ? next.after : plan.posted
    if (next.changes) {
      const posted = await postPreparedReview({
        pull,
        deps,
        io,
        headSha: plan.headSha,
        input: replyReviewInput(plan, next, kept),
        paths,
        dryRun: false,
        author: plan.author,
      }).catch((error: unknown) => {
        // The head check runs before anything is submitted; other review errors can follow a submit.
        // Replies already written went out under this identity, so that failure is a write failure.
        if (error instanceof HeadMovedError && out.replied.length === 0) throw error
        throw new ReviewPostFailed(error)
      })
      out.review = { url: posted.outcome.urls.join(' '), event: posted.outcome.event }
      out.problems.push(...posted.outcome.warnings)
      if (posted.checkProblem !== undefined) out.problems.push(posted.checkProblem)
      if (posted.staleQuestionsProblem !== undefined) {
        out.problems.push(posted.staleQuestionsProblem)
      }
    }
  }
  for (const judgment of judgments) {
    if (!(wrote.get(judgment.thread) ?? (await replyIn(judgment)))) continue
    if (judgment.outcome !== 'settled' || plan.resolvedThreads.has(judgment.thread)) continue
    try {
      await resolveThreads(deps.runner(owner, name), [judgment.thread])
      out.resolved.push(judgment.thread)
    } catch (error) {
      out.problems.push(`thread ${judgment.thread} was not resolved: ${message(error)}`)
    }
  }
  return out
}
