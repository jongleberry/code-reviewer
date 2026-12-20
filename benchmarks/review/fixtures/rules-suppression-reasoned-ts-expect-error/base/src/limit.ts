export function parseLimit(value: string): number {
  const limit = Number.parseInt(value, 10)
  if (Number.isNaN(limit) || limit < 1) throw new RangeError(`bad limit: ${value}`)
  return Math.min(limit, 100)
}
