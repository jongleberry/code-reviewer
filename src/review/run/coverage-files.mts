import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { diffFileName, splitDiff } from '../diff-files.mts'
import { unquoteGitPath } from '../git-path.mts'
import { FILES_PER_SUBAGENT } from '../coverage.mts'
import { isSourcePath } from '../triggers.mts'

/** A file the pillars were asked to review, with its changed lines and the absolute path of its patch. */
export type ReviewedFile = { path: string; lines: number; patch: string }

/**
 * The files of the diff the pillars review: the whole pull request, or the since-diff of a
 * follow-up, listed from the patch `prepare` wrote. A patch file is named by its position, as
 * `writeDiff` named it.
 */
export function reviewedFiles(out: string, sinceSha: string | null): ReviewedFile[] {
  const dir = sinceSha === null ? 'diff' : 'since'
  const path = join(out, `${dir}.patch`)
  if (!existsSync(path)) return []
  return splitDiff(readFileSync(path, 'utf8')).map((file, index) => ({
    path: unquoteGitPath(file.path),
    lines: file.added + file.removed,
    patch: join(out, dir, diffFileName(index)),
  }))
}

/**
 * The changed hand-written source files, largest change first. A file only carried commits change
 * (the pillars are told to skip it) and a file the head no longer has are left out.
 */
export function sourceFiles(
  files: readonly ReviewedFile[],
  options: {
    carried: readonly string[]
    generatedPaths: readonly string[]
    exists: (path: string) => boolean
  },
): ReviewedFile[] {
  return files
    .filter(
      (file) =>
        isSourcePath(file.path, options.generatedPaths) &&
        !options.carried.includes(file.path) &&
        options.exists(file.path),
    )
    .toSorted((a, b) => b.lines - a.lines || a.path.localeCompare(b.path))
}

/**
 * Splits the files among at most `max` subagents of at most `FILES_PER_SUBAGENT` files
 * each: as many subagents as the files need, filled in the order given, each file to the subagent
 * with the fewest changed lines so far. Files past what `max` subagents hold are left out.
 */
export function splitForCoverage(
  files: readonly ReviewedFile[],
  max: number,
): { groups: ReviewedFile[][]; leftOut: ReviewedFile[] } {
  const count = Math.min(max, Math.ceil(files.length / FILES_PER_SUBAGENT))
  const covered = files.slice(0, count * FILES_PER_SUBAGENT)
  const groups: ReviewedFile[][] = Array.from({ length: count }, () => [])
  const lines = groups.map(() => 0)
  for (const file of covered) {
    const open = groups.flatMap((group, at) => (group.length < FILES_PER_SUBAGENT ? [at] : []))
    const target = open.reduce((best, at) =>
      (lines[at] as number) < (lines[best] as number) ? at : best,
    )
    ;(groups[target] as ReviewedFile[]).push(file)
    lines[target] = (lines[target] as number) + file.lines
  }
  return { groups, leftOut: files.slice(count * FILES_PER_SUBAGENT) }
}
