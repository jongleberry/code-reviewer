import { logger } from '../logger.mts'

const isWeekend = (date: Date): boolean => date.getUTCDay() === 0 || date.getUTCDay() === 6

const key = (date: Date): string => date.toISOString().slice(0, 10)

export function isBusinessDay(date: Date, holidays: ReadonlySet<string> = new Set()): boolean {
  return !isWeekend(date) && !holidays.has(key(date))
}

/** The date `count` business days after `from`; a negative count walks back. */
export function addBusinessDays(
  from: Date,
  count: number,
  holidays: ReadonlySet<string> = new Set(),
): Date {
  const step = count < 0 ? -1 : 1
  const result = new Date(from)
  let left = Math.abs(count)
  while (left > 0) {
    result.setUTCDate(result.getUTCDate() + step)
    if (isBusinessDay(result, holidays)) left -= 1
  }
  logger.debug('business days added', { from: key(from), count, to: key(result) })
  return result
}

export function businessDaysBetween(
  a: Date,
  b: Date,
  holidays: ReadonlySet<string> = new Set(),
): number {
  const [from, to] = a <= b ? [a, b] : [b, a]
  const cursor = new Date(from)
  let days = 0
  while (cursor < to) {
    if (isBusinessDay(cursor, holidays)) days += 1
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return days
}
