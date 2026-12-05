import type { RunTextCommand } from '../gh-cli/index.mts'
import type { SinceDiff } from './since-diff.mts'
import { reviewableLines, sourceLines, type ChangedFile } from './triggers.mts'

export type CompareJson = {
  status?: string
  files?: { filename: string; status?: string; additions?: number; deletions?: number }[]
}

export const MAX_COMPARE_FILES = 300

export const changedFile = (file: {
  filename: string
  status?: string
  additions?: number
  deletions?: number
}): ChangedFile => ({
  path: file.filename,
  lines: (file.additions ?? 0) + (file.deletions ?? 0),
  ...(file.status === 'renamed' ? { renamed: true } : {}),
})

/** What the compare API at `url` says of a range: its files, and how many lines they change. */
export async function compareRange(
  run: RunTextCommand,
  url: string,
  generatedPaths?: readonly string[],
): Promise<SinceDiff> {
  let parsed: CompareJson
  try {
    parsed = JSON.parse(await run(['api', url])) as CompareJson
  } catch {
    // An unknown base (force-pushed away and garbage-collected) is a rewrite.
    return { status: 'missing', paths: [], lines: 0, sourceLines: 0 }
  }
  const files = parsed.files ?? []
  return {
    status: parsed.status ?? 'missing',
    paths: files.map((file) => file.filename),
    // The compare API lists at most 300 files; more means the since-diff is a rewrite.
    ...(files.length >= MAX_COMPARE_FILES ? { truncated: true } : {}),
    lines: reviewableLines(files.map(changedFile), generatedPaths),
    sourceLines: sourceLines(files.map(changedFile), generatedPaths),
  }
}
