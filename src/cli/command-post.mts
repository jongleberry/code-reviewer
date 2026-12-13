import {
  completeReview,
  parseReviewInput,
  postFinalReview,
  postedStep,
  type CheckRunResult,
  type PostOutcome,
  type PullTarget,
  type ReviewInput,
  type ReviewIo,
} from '../review/index.mts'
import { resolveAnswers } from '../review/settings.mts'
import { actionable } from '../review/render.mts'
import type { TextLimits } from '../review/concise.mts'
import { savePostedFindings } from '../tracker/posted-file.mts'
import { recordPosted } from '../tracker/record.mts'
import { readHeld, recordRelease } from '../run/released.mts'
import type { ReviewDeps } from './deps.mts'
import { answersFor } from './post-answers.mts'
import { requireValidConfig } from './config-check.mts'
import { postOptions, type PostValues } from './post-options.mts'
import { checkRunFor, labelsFor } from './review-settings.mts'

export type PostCommandValues = PostValues & {
  'head-sha'?: string | undefined
  input?: string | undefined
  'dry-run'?: boolean | undefined
}

export type PostResult = {
  /** The `reviewId` of the review that landed, from its hidden marker; absent when it could not be read back. */
  reviewId?: string | undefined
  outcome: PostOutcome
  /** What `post` prints; a dry run prints the outcome alone. */
  printed: Record<string, unknown>
  /** Set when the review is posted but its check run could not be completed, so `status` does not pass it yet; `post` again completes it. */
  checkProblem?: string
}

const checkProblemOf = (checkRun: CheckRunResult): string | undefined =>
  checkRun.status === 'failed'
    ? `the review is posted, but its check run was not completed: ${checkRun.error}`
    : undefined

const withoutPlacements = ({ placements: _placements, ...rest }: PostOutcome) => rest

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
  author?: string
}

/**
 * Shared posting path for `post`: posts the review (or previews on dry run), moves
 * labels, completes the check run, records the tracker row, saves per-finding placements when a
 * run directory exists, and posts any thread answers. The check run is written only after
 * every review part is posted, so a partial post never reads as finished.
 */
export async function postPreparedReview(args: PreparedPost): Promise<PostResult> {
  const { pull, deps, io, headSha, input, dryRun, inputPath, textLimits, author } = args
  const enabled = resolveAnswers(deps.configs(), pull.repo).enabled
  const outcome = await postFinalReview(io, enabled ? input : { ...input, answers: [] }, headSha, {
    dryRun,
    ...(textLimits === undefined ? {} : { textLimits }),
    ...(author === undefined ? {} : { author }),
  })
  if (dryRun) return { outcome, printed: withoutPlacements(outcome) }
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
    // This head was posted before (here or on another machine): nothing was submitted, so there
    // is no new tracker row or thread reply; the labels are closed out and the check run is
    // completed, which finishes a post whose check write failed.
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
  const answered = await answersFor(deps, pull, input, trusted, outcome.confirmed, enabled)
  const problems = [saved.trackerProblem, tracked.trackerProblem].filter((p) => p !== undefined)
  const printed = {
    ...withoutPlacements(outcome),
    reviews: outcome.reviews.length,
    lifecycle,
    ...answered,
    checkRun,
    ...(problems.length === 0 ? {} : { trackerProblem: problems.join('; ') }),
    ...(checkProblem === undefined ? {} : { checkProblem }),
  }
  return { outcome, printed, ...(checkProblem === undefined ? {} : { checkProblem }) }
}

/** `code-reviewer post`: renders and posts `--input` on `--head-sha`, then closes the labels and the tracker row. */
export async function postCommand(
  values: PostCommandValues,
  pull: PullTarget,
  deps: ReviewDeps,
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

/**
 * The `code-reviewer post` a person runs: `postCommand`, then a record of the release of the rules
 * the run was held for. The automatic post of `run` calls `postCommand` and never releases. A dry
 * run releases nothing. A rerun that finds the held review already posted records the release an
 * earlier run could not (its read-back failed); a repeated line is harmless, as the newest wins. A
 * failure to write the record is reported beside the post and never fails it.
 */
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
