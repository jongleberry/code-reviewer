import { formatAmount } from '../format/money.mts'

type Column = { label: string; code: string }

const COLUMNS: Column[] = [
  { label: 'US dollars', code: 'USD' },
  { label: 'Euros', code: 'EUR' },
  { label: 'Pounds', code: 'GBP' },
]

export function rollupHeader(totals: Record<string, number>): string[] {
  return COLUMNS.map(
    (column) => `${column.label}: ${formatAmount(totals[column.code] ?? 0, column.code)}`,
  )
}
