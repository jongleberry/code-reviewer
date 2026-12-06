import type { Row } from './types.mts'

const quote = (text: string): string => `"${text.replaceAll('"', '""')}"`

export function toCsvLine(row: Row): string {
  if (!Number.isFinite(row.amount)) throw new RangeError(`row ${row.id} has no amount`)
  return [row.id, String(row.amount), quote(row.note)].join(',')
}
