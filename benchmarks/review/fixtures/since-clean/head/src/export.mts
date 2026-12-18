export type Row = { id: string; name: string }

function quote(value: string): string {
  return /[",\n]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

export function toCsv(rows: Row[]): string {
  const lines = rows.map((row) => `${quote(row.id)},${quote(row.name)}`)
  return ['id,name', ...lines].join('\n')
}
