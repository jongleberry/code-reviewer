import type { FollowUpContext } from './context.mts'
import { DEFAULT_PLAN_VALUES } from './plan-settings.mts'
import type { PrepareOptions } from './prepare.mts'
import type { SinceDiff } from './since-diff.mts'
import type { PrepareIo } from './prepare-io.mts'
import { prepareOwnChange } from './own-change-prepare.mts'
import { prepareSql, type SqlPrepare } from './sql-prepare.mts'
import { writeDiff, type Write } from './write-diff.mts'

/** The merge base of the base tip and the head in `tree`; the base tip itself when git cannot say. */
async function mergeBaseOf(
  io: PrepareIo,
  tree: string | undefined,
  baseSha: string,
  headSha: string,
): Promise<string> {
  if (tree === undefined) return baseSha
  try {
    return await io.mergeBase(tree, baseSha, headSha)
  } catch {
    return baseSha
  }
}

/**
 * Compares the head with the last reviewed SHA, when there is one that is not the head (the same head with a changed description has an empty since-diff). An ahead
 * since-diff is written under `since/`, and the SQL check runs on it (see `prepareSql`), so a small
 * follow-up that edits a query is not light. A first review has no since-diff: the check runs on
 * the whole pull request `patch` instead and is returned as `sql`.
 */
export async function prepareSince(
  io: PrepareIo,
  options: PrepareOptions,
  write: Write,
  diff: { context: FollowUpContext; headSha: string; patch: string },
): Promise<{
  since: SinceDiff | undefined
  written: string[]
  sql: SqlPrepare
  problems: string[]
}> {
  const { context, headSha, patch } = diff
  const values = options.values ?? DEFAULT_PLAN_VALUES
  const sqlInput = { values, rules: options.sqlRules, tree: options.tree }
  if (context.reviewedSha === null) {
    // The pull request diff runs from the merge base, so its removed lines are read there.
    const base = await mergeBaseOf(io, options.tree, context.baseSha, headSha)
    return {
      since: undefined,
      written: [],
      sql: await prepareSql(io, { ...sqlInput, patch, base }),
      problems: [],
    }
  }
  if (context.reviewedSha === headSha) {
    if (context.descriptionChanged !== true) {
      return { since: undefined, written: [], sql: {}, problems: [] }
    }
    // Only the description changed: the follow-up has an empty diff since the reviewed head.
    return {
      since: { status: 'identical', paths: [], lines: 0 },
      written: writeDiff(options.out, 'since', '', write),
      sql: {},
      problems: [],
    }
  }
  const since = await io.compare(context.reviewedSha, headSha, values.generatedPaths, options.tree)
  if (since.status !== 'ahead') {
    const own = await prepareOwnChange(io, write, {
      since,
      tree: options.tree,
      out: options.out,
      values,
      rules: options.sqlRules,
      shas: {
        reviewedSha: context.reviewedSha,
        reviewedBaseSha: options.reviewedBase?.(context.reviewedSha),
        baseSha: context.baseSha,
        headSha,
      },
    })
    return { ...own, sql: {} }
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
    return { since: { ...since, unavailable }, written: [], sql: {}, problems: [] }
  }
  const sql = await prepareSql(io, { ...sqlInput, patch: sincePatch, base: context.reviewedSha })
  const written = writeDiff(options.out, 'since', sincePatch, write)
  return { since: { ...since, ...sql }, written, sql: {}, problems: [] }
}
