import { postAnswers, type AnswersOutcome } from '../review/answers-post.mts'
import type { ReviewInput } from '../review/finding.mts'
import { resolveAnswers } from '../review/settings.mts'
import type { PullTarget } from '../review/target.mts'
import type { TrustedAuthors } from '../review/trust.mts'
import type { ReviewDeps } from './deps.mts'

/**
 * Replies to the threads the review answers, once it is posted. Nothing is posted when the
 * answers setting is off, whatever `review.json` holds; the output then says so. Absent when the
 * input has no answers. Nothing is posted until the review is confirmed.
 */
export async function answersFor(
  deps: ReviewDeps,
  pull: PullTarget,
  input: ReviewInput,
  trusted: () => Promise<TrustedAuthors>,
  confirmed: boolean,
  enabled = resolveAnswers(deps.configs(), pull.repo).enabled,
  paths?: ReadonlySet<string>,
): Promise<{ answers: AnswersOutcome | { off: true } } | Record<string, never>> {
  if (input.answers === undefined || input.answers.length === 0) return {}
  if (!enabled) return { answers: { off: true } }
  if (!confirmed) {
    const skipped = input.answers.map(({ thread }) => ({
      thread,
      why: 'the review was not confirmed as posted',
    }))
    return { answers: { replied: [], skipped, failed: [] } }
  }
  return {
    answers: await postAnswers(deps.createAnswerIo(pull, paths), await trusted(), input.answers),
  }
}
