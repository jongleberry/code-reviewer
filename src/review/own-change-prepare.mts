import { join } from 'node:path'

import type { PlanValues } from './plan-settings.mts'
import type { PrepareIo } from './prepare-io.mts'
import type { SinceDiff } from './since-diff.mts'
import { prepareSql } from './sql-prepare.mts'
import { reviewableLines, sourceLines } from './triggers.mts'
import { writeDiff, type Write } from './write-diff.mts'

/** The change's zero-context patch, which `keepChangedCode` reads to find the changed lines. */
export const OWN_CHANGE_LINES_FILE = 'since-lines.patch'

/**
 * After a rewrite (the reviewed SHA is not an ancestor of the head), measures how the pull
 * request's own diff changed with local git and writes it under `since/` like an ahead since-diff,
 * so the plan can review it as a follow-up. `since` is what the compare API said. Without a
 * checkout nothing is measured and the plan reviews in full; a failure of local git is returned in
 * `problems` and as `unavailable`, which the plan reports.
 */
export async function prepareOwnChange(
  io: PrepareIo,
  write: Write,
  args: {
    since: SinceDiff
    tree: string | undefined
    out: string
    values: PlanValues
    rules: string | undefined
    shas: { reviewedSha: string; baseSha: string; headSha: string }
  },
): Promise<{ since: SinceDiff; written: string[]; problems: string[] }> {
  const { since, tree, out, values } = args
  if (tree === undefined) return { since, written: [], problems: [] }
  const result = await io.ownChange(tree, args.shas)
  if ('problem' in result) {
    const unavailable = { ...since, rewritten: true as const, unavailable: result.problem }
    return { since: unavailable, written: [], problems: [result.problem] }
  }
  const { change } = result
  const sql = await prepareSql(io, {
    values,
    rules: args.rules,
    tree,
    patch: change.patch,
    base: change.tree,
  })
  write(join(out, OWN_CHANGE_LINES_FILE), change.zeroContext)
  return {
    since: {
      status: since.status,
      rewritten: true,
      paths: change.files.map((file) => file.path),
      lines: reviewableLines(change.files, values.generatedPaths),
      sourceLines: sourceLines(change.files, values.generatedPaths),
      ...sql,
    },
    written: [...writeDiff(out, 'since', change.patch, write), OWN_CHANGE_LINES_FILE],
    problems: [],
  }
}
