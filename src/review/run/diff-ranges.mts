import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { diffFileName, renderIndexFile, splitDiff, type DiffFile } from '../diff-files.mts'
import { unquoteGitPath } from '../git-path.mts'
import { isGenerated } from '../triggers.mts'

/**
 * A diff whose patches total more than this is split. A step prints them in one call, and one
 * result holds 400,000 bytes (`OUTPUT_BYTES`) along with whatever else that call prints.
 */
export const SPLIT_BYTES = 300_000
/** What one range's patches total at most; one larger patch is a range of its own. */
export const RANGE_BYTES = 150_000
/** When a diff is split, and what one range holds at most, in bytes; the live sizes. */
const LIVE_SIZES = { split: SPLIT_BYTES, range: RANGE_BYTES }
/** The pillars run once per range. */
export const SPLIT_PILLARS: readonly string[] = ['rules']

/** One part of a large diff, staged as its own directory of patches with an `INDEX.md`. */
export type DiffRange = {
  /** From 1. */
  number: number
  count: number
  dir: string
  files: number
  /** The changed files of the whole diff. */
  changed: number
  /** How a gap names the range: its number and its first and last patch. */
  label: string
  /** Generated files no range holds, because each patch alone is too large to read. */
  unread: readonly string[]
}

type Patch = { file: DiffFile; name: string; bytes: number }

/** Consecutive patches, in diff order, packed into ranges of at most `limit` bytes. */
function pack(patches: readonly Patch[], limit: number): Patch[][] {
  const groups: Patch[][] = [[]]
  let used = 0
  for (const patch of patches) {
    if (used > 0 && used + patch.bytes > limit) {
      groups.push([])
      used = 0
    }
    ;(groups.at(-1) as Patch[]).push(patch)
    used += patch.bytes
  }
  return groups
}

function label(number: number, count: number, source: string, group: readonly Patch[]): string {
  const [first, last] = [group[0]?.name, group.at(-1)?.name]
  const span = first === last ? first : `${first} to ${last}`
  return `range ${number} of ${count}${first === undefined ? '' : ` (${source}/${span})`}`
}

/**
 * Splits the diff the pillars review (the since-diff of a follow-up) into ranges of whole patches
 * under `<out>/ranges/`, every changed file in exactly one, except a generated file whose patch
 * alone is over `SPLIT_BYTES`: that one is listed in `unread`. Undefined when the diff is small
 * enough for one result, so nothing changes for it. Only a benchmark case passes its own `sizes`.
 */
export function splitDiffRanges(
  { out, sinceSha }: { out: string; sinceSha: string | null },
  generatedPaths: readonly string[] = [],
  sizes: { split: number; range: number } = LIVE_SIZES,
): DiffRange[] | undefined {
  const source = sinceSha === null ? 'diff' : 'since'
  const path = join(out, `${source}.patch`)
  if (!existsSync(path)) return undefined
  const patches = splitDiff(readFileSync(path, 'utf8')).map((file, index): Patch => ({
    file,
    name: diffFileName(index),
    bytes: Buffer.byteLength(file.text),
  }))
  if (patches.reduce((sum, { bytes }) => sum + bytes, 0) <= sizes.split) return undefined
  const tooLarge = ({ file, bytes }: Patch) =>
    bytes > sizes.split && isGenerated(unquoteGitPath(file.path), generatedPaths)
  const unread = patches.filter(tooLarge).map(({ file }) => unquoteGitPath(file.path))
  const groups = pack(
    patches.filter((patch) => !tooLarge(patch)),
    sizes.range,
  )
  const root = join(out, 'ranges')
  rmSync(root, { recursive: true, force: true })
  return groups.map((group, at) => {
    const dir = join(root, String(at + 1))
    mkdirSync(dir, { recursive: true })
    for (const { file, name } of group) writeFileSync(join(dir, name), file.text)
    const files = group.map(({ file }) => file)
    const names = group.map(({ name }) => name)
    writeFileSync(join(dir, 'INDEX.md'), renderIndexFile(files, dir, names))
    return {
      number: at + 1,
      count: groups.length,
      dir,
      files: group.length,
      changed: patches.length,
      label: label(at + 1, groups.length, source, group),
      unread,
    }
  })
}
