import type { Row } from './types.mts'

const quote = (text: string): string => `"${text.replaceAll('"', '""')}"`

export function toCsvLine(row: Row): string {
  return [row.id, String(row.amount), quote(row.note)].join(',')
}
