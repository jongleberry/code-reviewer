import type { FailureClass } from './types.mts'

/** When a usage limit resets: the text the CLI printed, and the instant it names when that can be told. */
export type UsageLimitReset = { resetText?: string; resetsAt?: string }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const RESETS = /\bresets\s+(.+?)\s*$/iu
const WHEN =
  /^(?:([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s+\(([^)]+)\)$/iu
const DAY_MS = 24 * 60 * 60 * 1000

/** The offset of `zone` from UTC at `ms`, in milliseconds. Throws a `RangeError` for an unknown zone. */
function offsetMs(ms: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(ms))
  const at = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  const wall = Date.UTC(
    at('year'),
    at('month') - 1,
    at('day'),
    at('hour'),
    at('minute'),
    at('second'),
  )
  return wall - Math.floor(ms / 1000) * 1000
}

/** The instant whose wall clock in `zone` reads `wall` (given as if it were UTC). */
function instantIn(wall: number, zone: string): number {
  const first = wall - offsetMs(wall, zone)
  return wall - offsetMs(first, zone)
}

/**
 * The instant a reset text such as `Dec 4, 11pm (America/Los_Angeles)` or `3:30pm (UTC)` names, as
 * an ISO string; undefined for a text of any other shape or an unknown zone. The text has no year,
 * so a date that is more than a day past is read as next year's; a time with no date is the next
 * time the clock reads it.
 */
export function parseReset(text: string, now: Date): string | undefined {
  const match = WHEN.exec(text.trim())
  if (match === null) return undefined
  const [, month, day, hour12, minute, meridiem, zone] = match
  if (Number(hour12) < 1 || Number(hour12) > 12) return undefined
  const hour = (Number(hour12) % 12) + (meridiem?.toLowerCase() === 'pm' ? 12 : 0)
  const monthIndex = month === undefined ? -1 : MONTHS.indexOf(month.toLowerCase())
  if (month !== undefined && monthIndex < 0) return undefined
  const clock = (zone as string).trim()
  try {
    const today = new Date(now.getTime() + offsetMs(now.getTime(), clock))
    const build = (year: number, mon: number, dom: number) =>
      instantIn(Date.UTC(year, mon, dom, hour, Number(minute ?? 0)), clock)
    const year = today.getUTCFullYear()
    let at =
      month === undefined
        ? build(year, today.getUTCMonth(), today.getUTCDate())
        : build(year, monthIndex, Number(day))
    if (month === undefined && at < now.getTime()) at += DAY_MS
    if (month !== undefined && at < now.getTime() - DAY_MS) {
      at = build(year + 1, monthIndex, Number(day))
    }
    return Number.isNaN(at) ? undefined : new Date(at).toISOString()
  } catch {
    return undefined
  }
}

/**
 * Whether a Claude `result` event is a usage limit (its structured `api_error`), and when it
 * resets. The reset comes from the result text, the only place the CLI prints it.
 */
export function usageLimitOf(
  event: Record<string, unknown>,
  now: Date = new Date(),
): UsageLimitReset | undefined {
  if (event.is_error !== true || event.api_error !== 'usage_limit_reached') return undefined
  const resetText = typeof event.result === 'string' ? RESETS.exec(event.result)?.[1] : undefined
  if (resetText === undefined) return {}
  const resetsAt = parseReset(resetText, now)
  return { resetText, ...(resetsAt === undefined ? {} : { resetsAt }) }
}

/** The `usageLimit` field of a failed step's record for `failure`; nothing for any other failure. */
export function resetOf(failure: FailureClass): { usageLimit?: UsageLimitReset } {
  if (failure.kind !== 'usage_limit') return {}
  const { resetText, resetsAt } = failure
  return {
    usageLimit: {
      ...(resetText === undefined ? {} : { resetText }),
      ...(resetsAt === undefined ? {} : { resetsAt }),
    },
  }
}

/** The one line for a usage limit of `harness`. */
export function usageLimitMessage(harness: string, { resetText }: UsageLimitReset): string {
  return `${harness} usage limit reached${resetText === undefined ? '' : `; resets ${resetText}`}`
}
