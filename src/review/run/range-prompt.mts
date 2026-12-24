import { join } from 'node:path'

import type { DiffRange } from './diff-ranges.mts'

function unreadNote({ unread }: DiffRange): string {
  return unread.length === 0
    ? ''
    : ` No run reviews these generated files, whose patches are too large to read: ${unread.map((path) => JSON.stringify(path)).join(', ')}. The report says so, so that is no friction.`
}

/**
 * The bullets of a run that reviews one range of a large diff. `whole` is the index of every
 * changed file the range is part of, and `what` names that diff.
 */
export function rangeLines(range: DiffRange, what: string, whole: string): string[] {
  return [
    `- \`${join(range.dir, 'INDEX.md')}\`: your part of ${what}, range ${range.number} of ${range.count}: ${range.files} of the ${range.changed} changed files, one numbered patch each in \`${range.dir}/\`. Review these files; other runs review the other ranges.${unreadNote(range)}`,
    `- \`${whole}\`: every changed file, for context. Report that the change lacks something only when this whole list lacks it.`,
  ]
}
