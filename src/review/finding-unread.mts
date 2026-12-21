import { ReviewError } from './finding.mts'

const MAX_UNREAD = 200

/** The changed files the review could not read: paths, bounded, absent when none. */
export function parseUnread(raw: unknown): { unread?: string[] } {
  if (raw === undefined) return {}
  if (!Array.isArray(raw)) throw new ReviewError('unread must be an array.')
  const unread = raw.slice(0, MAX_UNREAD).map((entry: unknown, index) => {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      throw new ReviewError(`unread[${index}] must be a non-empty string.`)
    }
    return entry.trim()
  })
  return unread.length === 0 ? {} : { unread }
}
