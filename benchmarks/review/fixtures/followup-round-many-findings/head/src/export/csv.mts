/** Serializes rows as CSV. */
export function toCsv(rows: string[][]): string {
  return rows.map((row) => row.join(',')).join('\n')
}

/** Handler of the new CSV export endpoint. */
export function exportCsv(): string {
  return toCsv([
    ['id', 'total'],
    ['1', '40'],
  ])
}
