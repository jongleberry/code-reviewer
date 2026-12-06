import { ReviewError } from '../finding.mts'

/** The `[start, end]` range of an expected finding: ascending positive integers, or null. */
export function parseLines(value: unknown, where: string): [number, number] | null {
  if (value === null || value === undefined) return null
  if (!Array.isArray(value) || value.length !== 2)
    throw new ReviewError(`${where}: lines must be [start, end] or null`)
  const [start, end] = value as unknown[]
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    (start as number) < 1 ||
    (end as number) < (start as number)
  )
    throw new ReviewError(`${where}: lines must be ascending positive integers`)
  return [start as number, end as number]
}
