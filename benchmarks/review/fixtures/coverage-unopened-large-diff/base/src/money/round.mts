import { logger } from '../logger.mts'

/** Rounds half away from zero to `places` decimal places without float surprises like 1.005. */
export function roundHalfUp(value: number, places = 2): number {
  const factor = 10 ** places
  const scaled = Math.abs(value) * factor
  const rounded = Math.round(Number((scaled + Number.EPSILON * scaled).toPrecision(15)))
  return (Math.sign(value) * rounded) / factor
}

/** Splits `cents` into `parts` shares that differ by at most one cent and sum to the total. */
export function allocate(cents: number, parts: number): number[] {
  if (!Number.isInteger(cents) || !Number.isInteger(parts) || parts < 1) {
    logger.error('cannot allocate', { cents, parts })
    throw new RangeError('cents and parts must be integers, and parts at least 1')
  }
  const base = Math.floor(cents / parts)
  const extra = cents - base * parts
  return Array.from({ length: parts }, (_, index) => base + (index < extra ? 1 : 0))
}

export function toCents(amount: number): number {
  return Math.round(amount * 100)
}

export function fromCents(cents: number): number {
  return cents / 100
}
