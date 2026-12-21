import { ReviewError } from './finding.mts'

/** The most unread paths `review.json` keeps; `unreadTotal` keeps the full count. */
export const MAX_UNREAD = 200

const MAX_CUT_OFF = 20

const strings = (raw: unknown, name: string, max: number): string[] => {
  if (!Array.isArray(raw)) throw new ReviewError(`${name} must be an array.`)
  return raw.slice(0, max).map((entry: unknown, index) => {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      throw new ReviewError(`${name}[${index}] must be a non-empty string.`)
    }
    return entry.trim()
  })
}

/**
 * What the posted body says the review could not read: `unread` (changed files, bounded), the full
 * `unreadTotal` when the list was cut, and `cutOff` (steps that were cut off and never re-read).
 * Each is absent when there is nothing to say.
 */
export function parseUnread(raw: Record<string, unknown>): {
  unread?: string[]
  unreadTotal?: number
  cutOff?: string[]
} {
  const unread = raw.unread === undefined ? [] : strings(raw.unread, 'unread', MAX_UNREAD)
  const cutOff = raw.cutOff === undefined ? [] : strings(raw.cutOff, 'cutOff', MAX_CUT_OFF)
  const total = raw.unreadTotal
  if (total !== undefined && !(Number.isInteger(total) && (total as number) >= 0)) {
    throw new ReviewError('unreadTotal must be a non-negative integer.')
  }
  return {
    ...(unread.length === 0 ? {} : { unread }),
    ...(total === undefined || (total as number) <= unread.length
      ? {}
      : { unreadTotal: total as number }),
    ...(cutOff.length === 0 ? {} : { cutOff }),
  }
}
