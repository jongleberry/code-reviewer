import { renderIndexFile, type DiffFile } from './diff-files.mts'
import { renderIncomingIndex } from './incoming-index.mts'

/**
 * What the indexes of the later stack members total at most. It is a quarter of what one Codex
 * result holds, so indexes a step reads beside other input do not get that call cut.
 */
export const MAX_STACK_INDEX_BYTES = 100_000

export type StackIndexInput = { files: readonly DiffFile[]; dir: string }

/**
 * One `INDEX.md` text for each member, in order, bounded together. While they fit, each lists every
 * file. Over the bound, the smallest are placed first so that one within an equal share stays whole,
 * and a larger one lists what fits (files `changed` by this pull request first) and counts the rest
 * by directory.
 */
export function renderStackIndexes(
  members: readonly StackIndexInput[],
  changed: ReadonlySet<string>,
): string[] {
  const full = members.map(({ files, dir }) => renderIndexFile(files, dir))
  const sizes = full.map((text) => Buffer.byteLength(text))
  if (sizes.reduce((total, size) => total + size, 0) <= MAX_STACK_INDEX_BYTES) return full
  const texts = [...full]
  let remaining = MAX_STACK_INDEX_BYTES
  const smallestFirst = sizes.map((_, at) => at).sort((a, b) => sizes[a]! - sizes[b]!)
  smallestFirst.forEach((at, placed) => {
    const share = Math.floor(remaining / (members.length - placed))
    const { files, dir } = members[at]!
    if (sizes[at]! > share)
      texts[at] = renderIncomingIndex(files, dir, changed, { maxBytes: share, fill: true })
    remaining -= Buffer.byteLength(texts[at]!)
  })
  return texts
}
