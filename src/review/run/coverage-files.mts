import { existsSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

import { harnessNamed } from '../../harness/registry.mts'
import { diffFileName, splitDiff } from '../diff-files.mts'
import { unquoteGitPath } from '../git-path.mts'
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
  /** Changed paths whose diff patch the pillar read, followed by absolute paths of other run inputs. */
  patchesRead: string[]
}

/** What each answered pillar read among the diff patches of `files`; a read is matched after resolving it against the checkout. */
export function pillarReads(
  results: readonly PillarResult[],
  files: readonly ReviewedFile[],
  tree: string,
  out: string,
): PillarReads[] {
  const run = resolve(out) + sep
  const changed = new Set(files.map((file) => file.path))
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
        // A read of the changed file itself gives no credit and is not a run input.
        if (patched !== undefined) opened.add(patched)
        else if (absolute.startsWith(run) && !changed.has(relative(tree, absolute)))
          inputs.add(absolute)
      }
      return {
        pillar: result.pillar,
        harness,
        recorded: harness !== null && harnessNamed(harness)?.recordsReads === true,
        patchesRead: [
          ...files.filter((file) => opened.has(file.path)).map((file) => file.path),
          ...inputs,
        ],
      }
    })
}

/**
 * The changed hand-written source files whose diff patch no pillar read, largest change first. A
 * read of the file itself does not count: the patch is what the pillars review. A file only carried
 * commits change (the pillars are told to skip it) and a file the head no longer has are left out.
 */
export function unreadSource(
  files: readonly ReviewedFile[],
  reads: readonly PillarReads[],
  options: {
    carried: readonly string[]
    generatedPaths: readonly string[]
    exists: (path: string) => boolean
  },
): ReviewedFile[] {
  const read = new Set(reads.flatMap((entry) => entry.patchesRead))
  return files
    .filter(
      (file) =>
        isSourcePath(file.path, options.generatedPaths) &&
        !read.has(file.path) &&
        !options.carried.includes(file.path) &&
        options.exists(file.path),
    )
    .toSorted((a, b) => b.lines - a.lines || a.path.localeCompare(b.path))
}

/**
 * The files to give the pass, in the order the cap fills, and which of them count as unread. A small
 * change gets only the unread ones. A large one (`secondLook`) then fills up with the source files a
 * pillar did read, largest first. When `recorded` is false, no file is known to be unread.
 */
export function coverageCandidates(
  files: readonly ReviewedFile[],
  reads: readonly PillarReads[],
  options: Parameters<typeof unreadSource>[2] & { secondLook: boolean; recorded: boolean },
): { candidates: ReviewedFile[]; unread: ReviewedFile[] } {
  const unread = options.recorded ? unreadSource(files, reads, options) : []
  if (!options.secondLook) return { candidates: unread, unread }
  const rest = unreadSource(files, [], options).filter((file) => !unread.includes(file))
  return { candidates: [...unread, ...rest], unread }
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
