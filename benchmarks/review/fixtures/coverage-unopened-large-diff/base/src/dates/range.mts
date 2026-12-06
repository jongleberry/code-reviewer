import { logger } from '../logger.mts'

export type DateRange = { start: Date; end: Date }

export function makeRange(start: Date, end: Date): DateRange {
  if (end.getTime() < start.getTime()) {
    logger.warn('range ends before it starts, swapping', { start: start.toISOString() })
    return { start: end, end: start }
  }
  return { start, end }
}

export function contains(range: DateRange, at: Date): boolean {
  return at.getTime() >= range.start.getTime() && at.getTime() < range.end.getTime()
}

export function overlaps(a: DateRange, b: DateRange): boolean {
  return a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime()
}

export function lengthInDays(range: DateRange): number {
  return Math.ceil((range.end.getTime() - range.start.getTime()) / 86_400_000)
}

/** Splits a range into consecutive pieces of at most `days` days. */
export function chunk(range: DateRange, days: number): DateRange[] {
  const pieces: DateRange[] = []
  let cursor = range.start.getTime()
  while (cursor < range.end.getTime()) {
    const next = Math.min(range.end.getTime(), cursor + days * 86_400_000)
    pieces.push({ start: new Date(cursor), end: new Date(next) })
    cursor = next
  }
  return pieces
}
