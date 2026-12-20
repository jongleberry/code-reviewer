import {
  completeReview,
  parseReviewInput,
  postFinalReview,
  postedStep,
  type PostOutcome,
  type PullTarget,
  type ReviewInput,
  type ReviewIo,
} from '../review/index.mts'
import { postPaths } from './head-paths.mts'
import { checkReview } from '../review/draft.mts'
import { resolveAnswers } from '../review/settings.mts'
import { actionable } from '../review/render.mts'
import type { TextLimits } from '../review/concise.mts'
import { savePostedFindings } from '../tracker/posted-file.mts'
import { recordPosted } from '../tracker/record.mts'
import { readHeld, recordRelease } from '../run/released.mts'
import type { ReviewDeps } from './deps.mts'
import { answersFor } from './post-answers.mts'
import { checkProblemOf, staleProblemOf, withoutPlacements } from './post-print.mts'
import { resolveStaleQuestions } from './post-questions.mts'
import { requireValidConfig } from './config-check.mts'
import { postOptions, type PostValues } from './post-options.mts'
import { checkRunFor, labelsFor } from './review-settings.mts'

export type PostCommandValues = PostValues & {
  'head-sha'?: string | undefined
  input?: string | undefined
  'dry-run'?: boolean | undefined
  clones?: string | undefined
}

export type PostResult = {
  /** The `reviewId` of the review that landed, from its hidden marker; absent when it could not be read back. */
  reviewId?: string | undefined
  outcome: PostOutcome
  /** What `post` prints; a dry run prints the outcome alone. */
  printed: Record<string, unknown>
  /** Set when the review is posted but its check run could not be completed, so `status` does not pass it yet; `post` again completes it. */
  checkProblem?: string
  /** An earlier question thread that could not be resolved, which may block a merge. */
  staleQuestionsProblem?: string
}

export type PreparedPost = {
  pull: PullTarget
  deps: ReviewDeps
  io: ReviewIo
  headSha: string
  input: ReviewInput
  dryRun: boolean
  /** Path to the review input JSON when posting from a run directory. */
  inputPath?: string
  textLimits?: TextLimits
  paths: Set<string>
  author?: string
}

/** Complete the check only after all parts post, then record the review and answer threads. */
export async function postPreparedReview(args: PreparedPost): Promise<PostResult> {
  const { pull, deps, io, headSha, input, dryRun, inputPath, textLimits, author, paths } = args
  const enabled = resolveAnswers(deps.configs(), pull.repo).enabled
  const outgoing = enabled ? input : { ...input, answers: [] }
  const outcome = await postFinalReview(io, outgoing, headSha, {
    paths,
    dryRun,
    ...(textLimits === undefined ? {} : { textLimits }),
    ...(author === undefined ? {} : { author }),
  })
  if (dryRun) {
    checkReview(outcome.reviews, paths, outgoing.answers)
    return { outcome, printed: withoutPlacements(outcome) }
  }
  const lifecycle = await completeReview(deps.createLabelIo(pull), await labelsFor(deps, pull.repo))
  // A repeat of an earlier post only finishes an open check: the head's newer verdict stands.
  const step = postedStep(outcome.verdict, outcome.urls)
  const checkRun = await checkRunFor(
    deps,
    pull,
    outcome.alreadyPosted === true ? { ...step, onlyIfOpen: true } : step,
    headSha,
  )
  const checkProblem = checkProblemOf(checkRun)
  if (outcome.alreadyPosted === true) {
    // Posted before (here or elsewhere): nothing was submitted, so no tracker row or thread reply;
    // the labels are closed out and the check run is completed, finishing a failed check write.
    return {
      outcome,
      printed: {
        outcome: 'noop',
        reason: 'review already posted',
        verdict: outcome.verdict,
        urls: outcome.urls,
        reviewIds: outcome.reviewIds,
        lifecycle,
        checkRun,
        ...(checkProblem === undefined ? {} : { checkProblem }),
      },
      ...(checkProblem === undefined ? {} : { checkProblem }),
    }
  }
  const tracked = recordPosted(deps.tracker(), {
    ...pull,
    headSha,
    ...(inputPath === undefined ? {} : { input: inputPath }),
    findings: actionable(input.findings),
    outcome,
  })
  const saved =
    inputPath === undefined
      ? {}
      : savePostedFindings(
          (path, text) => deps.writeFile(path, text),
          inputPath,
          headSha,
          input.findings,
          outcome.placements,
        )
  const trusted = () => io.trustedAuthors()
  const answered = await answersFor(deps, pull, input, trusted, outcome.confirmed, enabled, paths)
  const problems = [saved.trackerProblem, tracked.trackerProblem].filter((p) => p !== undefined)
  const stale = await resolveStaleQuestions(deps, pull, input, outcome, paths)
  const printed = {
    ...withoutPlacements(outcome),
    reviews: outcome.reviews.length,
    lifecycle,
    ...answered,
    ...stale,
    checkRun,
    ...(problems.length === 0 ? {} : { trackerProblem: problems.join('; ') }),
    ...(checkProblem === undefined ? {} : { checkProblem }),
  }
  return {
    outcome,
    printed,
    ...(checkProblem === undefined ? {} : { checkProblem }),
    ...staleProblemOf(stale),
  }
}

/** `code-reviewer post`: renders and posts `--input` on `--head-sha`, then closes the labels and the tracker row. */
export async function postCommand(
  values: PostCommandValues,
  pull: PullTarget,
  deps: ReviewDeps,
  paths?: Set<string>,
): Promise<PostResult> {
  if (values['head-sha'] === undefined || values.input === undefined) {
    throw new Error('post needs --head-sha and --input.')
  }
  const headSha = values['head-sha']
  const input = parseReviewInput(JSON.parse(deps.readFile(values.input)) as unknown)
  await requireValidConfig(deps, pull.repo)
  const posted = await postPreparedReview({
    pull,
    deps,
    io: deps.createIo(pull),
    paths: paths ?? (await postPaths(deps, pull.repo, headSha, values.input, values.clones)),
    headSha,
    input,
    dryRun: values['dry-run'] === true,
    inputPath: values.input,
    ...postOptions(values, (path) => deps.readFile(path), values.input, headSha),
  })
  // From the review read back, not the input: recovery from a failed submission can accept another
  // draft of the head, and the file may be rewritten while the post is in flight. A review that
  // was already posted keeps the input's id, as the post found it by that id.
  const landed =
    posted.outcome.alreadyPosted === true ? input.reviewId : posted.outcome.landedReviewId
  return { ...posted, reviewId: landed }
}

/** Only manual posts record a release. Repeating a release after a failed read-back is harmless. */
export async function postAndRelease(
  values: PostCommandValues,
  pull: PullTarget,
  deps: ReviewDeps,
): Promise<Record<string, unknown>> {
  // Read before the post: a forced rerun of the head can replace `held.json` while it is in flight.
  const held = values.input === undefined ? undefined : readHeld(deps.tracker(), values.input)
  const { printed, reviewId } = await postCommand(values, pull, deps)
  if (values['dry-run'] === true) return printed
  try {
    recordRelease(deps.tracker(), {
      ...pull,
      held,
      head: values['head-sha'] as string,
      input: values.input as string,
      reviewId,
    })
    return printed
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return {
      ...printed,
      releaseProblem: `the release of the held rules could not be recorded: ${reason}`,
    }
  }
}
