import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { PlanValues } from './plan-settings.mts'
import type { PrepareIo } from './prepare-io.mts'
import type { SinceDiff } from './since-diff.mts'
import type { OwnChange } from './own-change.mts'
import { prepareSql } from './sql-prepare.mts'
import { reviewableLines, sourceLines } from './triggers.mts'
import { writeDiff, type Write } from './write-diff.mts'

/** The change's zero-context patch, which `keepChangedCode` reads to find the changed lines. */
export const OWN_CHANGE_LINES_FILE = 'since-lines.patch'

/** The zero-context diff written for a rewritten follow-up; empty when it is gone, and the review goes on unfiltered. */
export function readOwnChangeLines(out: string): string {
  try {
    return readFileSync(join(out, OWN_CHANGE_LINES_FILE), 'utf8')
  } catch {
    return ''
  }
}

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
    /** `reviewedBaseSha` is the base tip the posted review used, from this machine's record of it; undefined when none is known. */
    shas: {
      reviewedSha: string
      reviewedBaseSha: string | undefined
      baseSha: string
      headSha: string
    }
  },
): Promise<{ since: SinceDiff; written: string[]; problems: string[] }> {
  const { since, tree } = args
  if (tree === undefined) return { since, written: [], problems: [] }
  const { reviewedBaseSha, ...rest } = args.shas
  const result =
    reviewedBaseSha === undefined
      ? { problem: 'The base the earlier review used is not recorded on this machine.' }
      : await io.ownChange(tree, { ...rest, reviewedBaseSha })
  const renames = 'change' in result ? result.change.files.filter((file) => file.renamed) : []
  if (renames.length > 0) {
    // One rename-free reading for every reader: the thresholds, the line filter and the SQL scan.
    const names = renames.map((file) => file.path)
    return { since: { ...since, rewritten: true, renames: names }, written: [], problems: [] }
  }
  return 'change' in result
    ? measured(io, write, { ...args, tree, change: result.change })
    : {
        since: { ...since, rewritten: true as const, unavailable: result.problem },
        written: [],
        problems: [result.problem],
      }
}

async function measured(
  io: PrepareIo,
  write: Write,
  args: {
    since: SinceDiff
    tree: string
    out: string
    values: PlanValues
    rules: string | undefined
    change: OwnChange
  },
): Promise<{ since: SinceDiff; written: string[]; problems: string[] }> {
  const { since, tree, out, values, change } = args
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
