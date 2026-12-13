import type { FollowUpContext } from './context.mts'
import { DEFAULT_PLAN_VALUES } from './plan-settings.mts'
import type { PrepareOptions } from './prepare.mts'
import type { SinceDiff } from './since-diff.mts'
import type { PrepareIo } from './prepare-io.mts'
import { prepareOwnChange } from './own-change-prepare.mts'
import { writeDiff, type Write } from './write-diff.mts'

/**
 * Compares the head with the last reviewed SHA, when there is one that is not the head (the same head with a changed description has an empty since-diff). An ahead
 * since-diff is written under `since/`.
 */
export async function prepareSince(
  io: PrepareIo,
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
  const since = await io.compare(context.reviewedSha, headSha, values.generatedPaths, options.tree)
  if (since.status !== 'ahead') {
    return prepareOwnChange(io, write, {
      since,
      tree: options.tree,
      out: options.out,
      values,
      shas: {
        reviewedSha: context.reviewedSha,
        reviewedBaseSha: options.reviewedBase?.(context.reviewedSha),
        baseSha: context.baseSha,
        headSha,
      },
    })
  }
  let sincePatch: string
  try {
    sincePatch = await io.compareDiff(context.reviewedSha, headSha, options.tree)
  } catch (error) {
    // Neither local git nor GitHub (which refuses a large diff) could produce the patch: the plan
    // reviews in full and says why.
    const reason = error instanceof Error ? error.message : String(error)
    // A failed command's message is `Command failed: <argv>` then its stderr: name the stderr.
    const lines = reason.split('\n').filter((line) => line.trim() !== '')
    const unavailable =
      lines.find((line) => !line.startsWith('Command failed:')) ?? lines[0] ?? 'no reason given'
    return { since: { ...since, unavailable }, written: [], problems: [] }
  }
  const written = writeDiff(options.out, 'since', sincePatch, write)
  return { since, written, problems: [] }
}
