import type { ReviewInput } from './finding.mts'

/** The proposal to split a large change, for the person reading: one line, not collapsed. */
export function splitSection(proposal: string | undefined): string[] {
  return proposal === undefined ? [] : [`**Consider splitting this up:** ${proposal}`]
}

/** The most files the unread line names inline; a longer list is collapsed. */
export const UNREAD_INLINE_MAX = 3

/**
 * One line saying part of the change could not be read, from the files left after the completion
 * pass; a long list goes in a collapsed block. Never changes the verdict.
 */
export function unreadSection(
  input: Pick<ReviewInput, 'unread' | 'unreadTotal' | 'cutOff'>,
): string[] {
  const { unread = [], cutOff = [] } = input
  if (unread.length === 0) {
    return cutOff.length === 0 ? [] : [`Cut off and not re-read: ${cutOff.join(', ')}.`]
  }
  const names = unread.map((path) => `\`${path}\``)
  if (unread.length <= UNREAD_INLINE_MAX) return [`Could not read: ${names.join(', ')}.`]
  const rows = names.map((name) => `- ${name}`).join('\n')
  const total = input.unreadTotal ?? unread.length
  const count = `${total} files${total > unread.length ? ` (showing ${unread.length})` : ''}`
  return [
    `Could not read ${count}.\n\n<details><summary>Files not read</summary>\n\n${rows}\n\n</details>`,
  ]
}

/** One line naming the repository's static checks, so a reader knows what this review did not look at. */
export function checksSection(checks: readonly string[] | undefined): string[] {
  return checks === undefined || checks.length === 0
    ? []
    : [`Repository checks the reviewer did not read: ${checks.join(', ')}.`]
}
