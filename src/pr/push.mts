import { pullRange } from '../review/local-diff.mts'
import { inspectPush } from '../review/push-inspect.mts'
import type { PushInspection, PushKind } from '../review/push-types.mts'
import { assertSha, resolvePull, type PullConfig } from './config.mts'

/** What was pushed since a commit. `unchanged` means nothing was. */
export type PushClassification = Omit<PushInspection, 'kind'> & {
  kind: PushKind | 'unchanged'
  repo: string
  pr: number
  baseSha: string
}

/**
 * Says what the push since `reviewedSha` amounts to: only merges of the base, a rebase that left
 * the pull request's own change the same, or a real change. It needs a checkout. A push that git
 * cannot prove light is `substantive`, with the reason in `problems`.
 */
export async function classifyPush(
  config: PullConfig & { tree: string },
  reviewedSha: string,
): Promise<PushClassification> {
  const { target, gh, git } = resolvePull(config)
  assertSha('reviewedSha', reviewedSha)
  const { baseSha, headSha } = await pullRange(target, gh, git, config.tree)
  const at = { ...target, baseSha }
  if (reviewedSha === headSha) {
    return {
      ...at,
      kind: 'unchanged',
      reason: 'The head has not moved.',
      reviewedSha,
      headSha,
      merges: [],
      mergesTotal: 0,
      problems: [],
    }
  }
  return { ...at, ...(await inspectPush(git, config.tree, { reviewedSha, baseSha, headSha })) }
}
