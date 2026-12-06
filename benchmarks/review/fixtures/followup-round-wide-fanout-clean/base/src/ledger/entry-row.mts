import { formatAmount } from '../format/money.mts'

export function entryRow(label: string, amount: number): string {
  return `${label.padEnd(20)}${formatAmount(amount, 'USD')}`
}
