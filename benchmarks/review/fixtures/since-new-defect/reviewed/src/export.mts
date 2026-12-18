export type Row = { id: string; name: string }

export function toCsv(rows: Row[]): string {
  const lines = rows.map((row) => `${row.id},${row.name}`)
  return ['id,name', ...lines].join('\n')
}
