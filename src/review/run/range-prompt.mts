import { join } from 'node:path'

import type { DiffRange } from './diff-ranges.mts'

function unreadNote({ unread }: DiffRange): string {
  return unread.length === 0
    ? ''
    : ` No run reviews these generated files, whose patches are too large to read: ${unread.map((path) => JSON.stringify(path)).join(', ')}. The report says so, so that is no friction.`
}

/** The bullet that assigns a run its range; `what` names what the range is a part of. */
function assignment(range: DiffRange, what: string): string {
  return `- \`${join(range.dir, 'INDEX.md')}\`: your part of ${what}, range ${range.number} of ${range.count}: ${range.files} of the ${range.changed} changed files, one numbered patch each in \`${range.dir}/\`. Review these files; other runs review the other ranges.${unreadNote(range)}`
}

/** The bullets of a first review's range run. `whole` is the index of every changed file. */
export function rangeLines(range: DiffRange, whole: string): string[] {
  return [
    assignment(range, 'the diff'),
    `- \`${whole}\`: every changed file, for context. Report that the change lacks something only when this whole list lacks it.`,
  ]
}

/**
 * The bullet of a follow-up's range run, after the follow-up's own. `whole` is the index of the
 * whole pull request: an earlier commit may hold what the since-diff does not.
 */
export function followUpRangeLine(range: DiffRange, whole: string): string {
  return `${assignment(range, 'those changes')} Report that the change lacks something only when the whole pull request, listed in \`${whole}\`, lacks it.`
}
