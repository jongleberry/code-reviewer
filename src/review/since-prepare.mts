import type { FollowUpContext } from './context.mts'
import { DEFAULT_PLAN_VALUES } from './plan-settings.mts'
import type { PrepareOptions } from './prepare.mts'
import type { SinceDiff } from './since-diff.mts'
import { readSince, type SinceReads } from './since-read.mts'
import { writeDiff, type Write } from './write-diff.mts'

/**
 * Compares the head with the last reviewed SHA, when there is one that is not the head (the same head with a changed description has an empty since-diff). An ahead
 * since-diff, or how the pull request's own diff changed across a rewrite, is written under
 * `since/`, so the plan can review it as a follow-up; without one the plan reviews in full.
 */
export async function prepareSince(
  io: SinceReads,
  options: PrepareOptions,
  write: Write,
  diff: { context: FollowUpContext; headSha: string },
): Promise<{
  since: SinceDiff | undefined
  written: string[]
  problems: string[]
}> {
  const { context, headSha } = diff
  const values = options.values ?? DEFAULT_PLAN_VALUES
  if (context.reviewedSha === null) {
    return { since: undefined, written: [], problems: [] }
  }
  if (context.reviewedSha === headSha) {
    if (context.descriptionChanged !== true) {
      return { since: undefined, written: [], problems: [] }
    }
    // Only the description changed: the follow-up has an empty diff since the reviewed head.
    return {
      since: { status: 'identical', paths: [], lines: 0 },
      written: writeDiff(options.out, 'since', '', write),
      problems: [],
    }
  }
  const { since, patch, problems } = await readSince(io, {
    tree: options.tree,
    generatedPaths: values.generatedPaths,
    shas: {
      reviewedSha: context.reviewedSha,
      reviewedBaseSha: options.reviewedBase?.(context.reviewedSha),
      baseSha: context.baseSha,
      headSha,
    },
  })
  const written = patch === undefined ? [] : writeDiff(options.out, 'since', patch, write)
  return { since, written, problems }
}
