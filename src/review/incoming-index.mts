import { posix } from 'node:path'

import { bySize, diffFileName, indexRow, splitDiff, type DiffFile } from './diff-files.mts'
import { unquoteGitPath } from './git-path.mts'
import { NUMBERED_DIFF_LEGEND } from './numbered-diff.mts'

/**
 * `incoming/INDEX.md` stays under this size. It is a third of what the Codex prompt supplies inline
 * (`INLINE_CONTENT_BYTES`), because the run's other indexes share that budget.
 */
export const MAX_INCOMING_INDEX_BYTES = 100_000
/** The most of the index kept for the directory counts when not every file is listed. */
const DIRECTORY_BYTES = 30_000
/** Room for the legend, the headings and the notes. */
const PROSE_BYTES = 2_000

/** The paths a patch touches, with the old path of each rename: the base may still change that one. */
export function patchPaths(patch: string): Set<string> {
  const paths = new Set<string>()
  for (const { path, text } of splitDiff(patch)) {
    paths.add(unquoteGitPath(path))
    const from = /^rename from (?:"(.*)"|(.*))$/mu.exec(text)
    if (from !== null) paths.add(unquoteGitPath((from[1] ?? from[2]) as string))
  }
  return paths
}

const bytes = (rows: readonly string[]) =>
  rows.reduce((total, row) => total + Buffer.byteLength(row) + 1, 0)

/** How many leading rows fit in `budget` bytes. */
function fitting(rows: readonly string[], budget: number): number {
  let used = 0
  const end = rows.findIndex((row) => (used += Buffer.byteLength(row) + 1) > budget)
  return end === -1 ? rows.length : end
}

/** One row per directory with its file count, rolled up into parent directories until the rows fit. */
function directoryRows(paths: readonly string[], limit: number): string[] {
  const directories = paths.map((path) => path.split('/').slice(0, -1))
  let depth = Math.max(...directories.map((parts) => parts.length))
  for (;;) {
    const counts = new Map<string, number>()
    for (const parts of directories) {
      const name = `${parts.slice(0, depth).join('/')}/`
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    const rows = [...counts]
      .sort(([a, m], [b, n]) => n - m || (a < b ? -1 : 1))
      .map(([name, count]) => `- ${JSON.stringify(name)}: ${count}`)
    if (depth === 0 || bytes(rows) <= limit) return rows
    depth -= 1
  }
}

/**
 * The index of what came in from the base, bounded whatever the size of the base merge. Files the
 * pull request also changed (`changed`) come first, then files in the same directories, then the
 * rest. When not every file fits, the rest and any file past the limit are counted by directory.
 * A later stack member's index is rendered the same way, within its share (`maxBytes`), and with
 * `fill`: any file of it can bear on a finding, so the other files take whatever room is left.
 */
export function renderIncomingIndex(
  files: readonly DiffFile[],
  dir: string,
  changed: ReadonlySet<string>,
  { maxBytes, fill }: { maxBytes: number; fill: boolean } = {
    maxBytes: MAX_INCOMING_INDEX_BYTES,
    fill: false,
  },
): string {
  const directories = new Set([...changed].map((path) => posix.dirname(path)))
  const entries = files
    .map((file, index) => ({
      file,
      path: unquoteGitPath(file.path),
      row: indexRow(file, dir, diffFileName(index)),
    }))
    .sort((a, b) => bySize(a.file, b.file))
  const same = entries.filter(({ path }) => changed.has(path))
  const near = entries.filter(
    ({ path }) => !changed.has(path) && directories.has(posix.dirname(path)),
  )
  const first = new Set([...same, ...near])
  const other = entries.filter((entry) => !first.has(entry))
  const ordered = [...same, ...near, ...other]
  const rows = ordered.map(({ row }) => row)
  const budget = maxBytes - PROSE_BYTES
  const directoryBytes = Math.min(DIRECTORY_BYTES, Math.floor(budget / 3))
  const listed =
    bytes(rows) <= budget
      ? rows.length
      : fitting(fill ? rows : rows.slice(0, first.size), budget - directoryBytes)

  const section = (title: string, start: number, count: number) => {
    const shown = rows.slice(start, Math.min(start + count, listed))
    if (shown.length === 0) return []
    const total = shown.length === count ? `${count}` : `${shown.length} of ${count}`
    return ['', `## ${title} (${total})`, '', ...shown]
  }
  const counted = ordered.slice(listed)
  return [
    NUMBERED_DIFF_LEGEND,
    '',
    `# Changed files (${files.length})`,
    ...section('Also changed by this pull request', 0, same.length),
    ...section('In a directory this pull request changes', same.length, near.length),
    ...section('Other files', first.size, other.length),
    ...(counted.length === 0
      ? []
      : [
          '',
          `## Not listed, counted by directory (${counted.length})`,
          '',
          `Each of these files has its patch in \`${dir}\` too; the first line of a patch, \`diff --git a/<path> b/<path>\`, names its file. A count includes the subdirectories that have no row.`,
          '',
          ...directoryRows(
            counted.map(({ path }) => path),
            directoryBytes,
          ),
        ]),
    '',
  ].join('\n')
}
