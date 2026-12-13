import type { FailureClass, UsageLimitReset } from './types.mts'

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

/**
 * The instants, earliest first, whose wall clock in `zone` reads `wall` (given as if it were UTC):
 * two when the clocks fall back over it, one usually, and for a time the clocks skip over the one
 * instant the offset before the change gives.
 */
function instantsIn(wall: number, zone: string): number[] {
  const offsets = new Set([offsetMs(wall - DAY_MS, zone), offsetMs(wall + DAY_MS, zone)])
  const found = [...offsets]
    .map((offset) => wall - offset)
    .filter((at) => at + offsetMs(at, zone) === wall)
    .sort((left, right) => left - right)
  return found.length > 0 ? found : [wall - offsetMs(wall - DAY_MS, zone)]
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
  if (Number(hour12) < 1 || Number(hour12) > 12 || Number(minute ?? 0) > 59) return undefined
  const hour = (Number(hour12) % 12) + (meridiem?.toLowerCase() === 'pm' ? 12 : 0)
  const monthIndex = month === undefined ? -1 : MONTHS.indexOf(month.toLowerCase())
  if (month !== undefined && monthIndex < 0) return undefined
  const clock = (zone as string).trim()
  try {
    const today = new Date(now.getTime() + offsetMs(now.getTime(), clock))
    const build = (year: number, mon: number, dom: number) =>
      instantsIn(Date.UTC(year, mon, dom, hour, Number(minute ?? 0)), clock)
    const year = today.getUTCFullYear()
    // A day the month does not have (Feb 31) would roll into the next month.
    if (
      month !== undefined &&
      new Date(Date.UTC(year, monthIndex, Number(day))).getUTCMonth() !== monthIndex
    ) {
      return undefined
    }
    // A time with no date is the earliest future reading of the local clock, which is today's or
    // tomorrow's (not 24 elapsed hours later: a daylight-saving change moves the offset).
    let at =
      month === undefined
        ? [
            ...build(year, today.getUTCMonth(), today.getUTCDate()),
            ...build(year, today.getUTCMonth(), today.getUTCDate() + 1),
          ].find((instant) => instant >= now.getTime())
        : build(year, monthIndex, Number(day))[0]
    if (month !== undefined && (at as number) < now.getTime() - DAY_MS) {
      at = build(year + 1, monthIndex, Number(day))[0]
    }
    // An impossible date makes `toISOString` throw a `RangeError`.
    return new Date(at as number).toISOString()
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
  return failure.kind === 'usage_limit' ? { usageLimit: failure.reset } : {}
}

/**
 * Whether every candidate a step ran hit a usage limit, so another pass over the same candidates
 * would fail the same way. A step whose earlier candidate failed for another reason (a crash, a
 * timeout) is not: a second pass starts again from that candidate.
 */
export function allUsageLimited(ran: {
  failure?: string
  skipped?: readonly { usageLimit?: true; optedOut?: true }[]
}): boolean {
  return (
    ran.failure === 'usage_limit' &&
    (ran.skipped ?? []).every((skipped) => skipped.usageLimit === true || skipped.optedOut === true)
  )
}

/** The one line for a usage limit of `harness`. */
export function usageLimitMessage(harness: string, { resetText }: UsageLimitReset): string {
  return `${harness} usage limit reached${resetText === undefined ? '' : `; resets ${resetText}`}`
}
