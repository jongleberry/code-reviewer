import { existsSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

import { harnessNamed } from '../../harness/registry.mts'
import { diffFileName, splitDiff } from '../diff-files.mts'
import { unquoteGitPath } from '../sql-scan.mts'
import { FILES_PER_SUBAGENT } from '../coverage.mts'
import { isSourcePath } from '../triggers.mts'
import type { PillarResult } from './types.mts'

/** A file the pillars were asked to review, with its changed lines and the absolute path of the patch they read for it. */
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

export type PillarReads = {
  pillar: string
  harness: string | null
  /** False when the harness does not record the files a step read, so its list says nothing. */
  recorded: boolean
  /** Changed paths (including reads of their patches), followed by absolute paths of other run inputs. */
  opened: string[]
}

/** What each answered pillar opened among `files`; a read is matched after resolving it against the checkout. */
export function pillarReads(
  results: readonly PillarResult[],
  files: readonly ReviewedFile[],
  tree: string,
  out: string,
): PillarReads[] {
  const run = resolve(out) + sep
  const checkout = resolve(tree) + sep
  const byPatch = new Map(files.map((file) => [resolve(file.patch), file.path]))
  return results
    .filter((result) => result.error === undefined)
    .map((result) => {
      const harness = result.ran?.harness ?? null
      const opened = new Set<string>()
      const inputs = new Set<string>()
      for (const read of result.reads ?? []) {
        const absolute = resolve(tree, read)
        const patched = byPatch.get(absolute)
        const inTree = relative(tree, absolute)
        if (patched !== undefined) opened.add(patched)
        else if (
          absolute.startsWith(run) &&
          (run.startsWith(checkout) || !absolute.startsWith(checkout))
        )
          inputs.add(absolute)
        else if (!inTree.startsWith('..')) opened.add(inTree)
      }
      return {
        pillar: result.pillar,
        harness,
        recorded: harness !== null && harnessNamed(harness)?.recordsReads === true,
        opened: [
          ...files.filter((file) => opened.has(file.path)).map((file) => file.path),
          ...inputs,
        ],
      }
    })
}

/**
 * The changed hand-written source files no pillar opened, largest change first. A file only carried
 * commits change (the pillars are told to skip it) and a file the head no longer has are left out.
 */
export function unopenedSource(
  files: readonly ReviewedFile[],
  reads: readonly PillarReads[],
  options: {
    carried: readonly string[]
    generatedPaths: readonly string[]
    exists: (path: string) => boolean
  },
): ReviewedFile[] {
  const opened = new Set(reads.flatMap((entry) => entry.opened))
  return files
    .filter(
      (file) =>
        isSourcePath(file.path, options.generatedPaths) &&
        !opened.has(file.path) &&
        !options.carried.includes(file.path) &&
        options.exists(file.path),
    )
    .toSorted((a, b) => b.lines - a.lines || a.path.localeCompare(b.path))
}

/**
 * Splits the unopened files among at most `max` subagents of at most `FILES_PER_SUBAGENT` files
 * each: as many subagents as the files need, the largest changes first, each file to the subagent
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
