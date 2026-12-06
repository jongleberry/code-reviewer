import { formatAmount } from '../format/money.mts'

export function closingBalance(entries: number[]): string {
  return formatAmount(
    entries.reduce((sum, one) => sum + one, 0),
    'EUR',
  )
}
