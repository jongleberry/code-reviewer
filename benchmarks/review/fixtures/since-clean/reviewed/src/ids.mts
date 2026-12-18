export function pageCount(total: number, pageSize: number): number {
  return Math.floor(total / pageSize)
}
