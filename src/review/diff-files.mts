import { NUMBERED_DIFF_LEGEND } from './numbered-diff.mts'

/** One file's section of a (numbered) unified diff. */
export type DiffFile = { path: string; text: string; added: number; removed: number }

// Git quotes a path holding a tab, quote, or non-ASCII byte; the index shows it as Git printed it.
const HEADER = /^diff --git (?:"a\/.*"|a\/.*) (?:"b\/(.*)"|b\/(.*))$/u

/**
 * Splits a unified diff (plain or numbered) into per-file sections, so a reviewer of a large pull
 * request can read one file's changes at a time. Text before the first file header is dropped.
 */
export function splitDiff(patch: string): DiffFile[] {
  const files: DiffFile[] = []
  let current: { path: string; lines: string[] } | undefined
  const flush = () => {
    if (current === undefined) return
    const hunks = current.lines.filter((line) => !line.startsWith('+++') && !line.startsWith('---'))
    files.push({
      path: current.path,
      text: `${current.lines.join('\n')}\n`,
      // Numbered lines put the marker after the two number columns; plain lines start with it.
      added: hunks.filter((line) => /^(?:[ \d]{14})?\+/u.test(line)).length,
      removed: hunks.filter((line) => /^(?:[ \d]{14})?-/u.test(line)).length,
    })
  }
  for (const line of patch.split('\n')) {
    const header = HEADER.exec(line)
    if (header !== null) {
      flush()
      current = { path: (header[1] ?? header[2]) as string, lines: [] }
    }
    current?.lines.push(line)
  }
  flush()
  return files
}

/** Patch file name for the file at `index`; names never derive from pull request paths. */
export function diffFileName(index: number): string {
  return `${String(index + 1).padStart(4, '0')}.patch`
}

/** Orders the files of an index, largest change first. */
export const bySize = (a: DiffFile, b: DiffFile) => b.added + b.removed - (a.added + a.removed)

/** One file's row of an index. */
export function indexRow(file: DiffFile, dir: string, name: string): string {
  return `- \`${dir}/${name}\` +${file.added} -${file.removed} ${file.path}`
}

/** A markdown index of the per-file patches, largest change first. */
export function renderDiffIndex(
  files: readonly DiffFile[],
  dir: string,
  names: readonly string[] = files.map((_, index) => diffFileName(index)),
): string {
  const rows = files
    .map((file, index) => ({ file, name: names[index] as string }))
    .sort((a, b) => bySize(a.file, b.file))
    .map(({ file, name }) => indexRow(file, dir, name))
  return [`# Changed files (${files.length})`, '', ...rows, ''].join('\n')
}

/** The `INDEX.md` a reviewer reads: the numbered-diff legend, then the index of per-file patches. */
export function renderIndexFile(
  files: readonly DiffFile[],
  dir: string,
  names?: readonly string[],
): string {
  return `${NUMBERED_DIFF_LEGEND}\n\n${renderDiffIndex(files, dir, names)}`
}

/**
 * The start of each file's patch, for a cheap call that only needs to see what the change is
 * about. Each file is clipped to `perFile` characters and the whole to `total`.
 */
export function diffExcerpt(files: readonly DiffFile[], perFile = 2500, total = 40_000): string {
  const parts: string[] = []
  let used = 0
  for (const file of files) {
    if (used >= total) break
    const text = file.text.length <= perFile ? file.text : `${file.text.slice(0, perFile)}\n…\n`
    const part = text.slice(0, total - used)
    parts.push(part)
    used += part.length
  }
  return parts.join('\n')
}
