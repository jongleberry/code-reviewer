// Pages are numbered from 1.
export function clampPage(page: number, last: number): number {
  return Math.min(Math.max(page, 0), last)
}
