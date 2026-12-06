import { formatAmount } from '../format/money.mts'

export function summarize(totals: number[]): string {
  const sum = totals.reduce((acc, one) => acc + one, 0)
  return `${totals.length} invoices, ${formatAmount(sum, 'USD')}`
}
