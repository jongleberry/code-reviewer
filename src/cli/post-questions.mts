import { splitRepo } from '../gh-cli/index.mts'
import type { PostOutcome } from '../review/index.mts'
import { resolveThreads } from '../review/index.mts'
import type { ReviewInput } from '../review/finding.mts'
import { staleQuestionThreads } from '../review/stale-questions.mts'
import type { PullTarget } from '../review/target.mts'
import type { ReviewDeps } from './deps.mts'

/**
 * Resolves this reviewer's earlier question threads once a new review is confirmed and no longer
 * needs them, so a stale thread does not block a merge that requires resolved conversations. A
 * problem is reported and never fails the post. Absent when nothing was resolved.
 */
export async function resolveStaleQuestions(
  deps: ReviewDeps,
  pull: PullTarget,
  input: ReviewInput,
  outcome: Pick<PostOutcome, 'confirmed' | 'landedReviewId' | 'firstReview'>,
  paths: ReadonlySet<string>,
): Promise<{ staleQuestions: { resolved: string[]; problem?: string } } | Record<string, never>> {
  if (!outcome.confirmed || outcome.landedReviewId === undefined) return {}
  // With no earlier review of its own there is no earlier thread to resolve, and no call to make.
  if (outcome.firstReview === true) return {}
  const resolved: string[] = []
  try {
    const trusted = await deps.createIo(pull).trustedAuthors()
    const conversation = await deps.createAnswerIo(pull, paths).conversation(trusted)
    const stale = staleQuestionThreads(
      conversation,
      trusted,
      input.questions,
      outcome.landedReviewId,
    )
    const { owner, name } = splitRepo(pull.repo)
    for (const id of stale) {
      await resolveThreads(deps.runner(owner, name), [id])
      resolved.push(id)
    }
    return resolved.length === 0 ? {} : { staleQuestions: { resolved } }
  } catch (error) {
    const problem = `earlier question threads were not resolved: ${error instanceof Error ? error.message : String(error)}`
    return { staleQuestions: { resolved, problem } }
  }
}
