import { formatAmount } from '../format/money.mts'

export function taxLine(subtotal: number, rate: number): string {
  return `Tax: ${formatAmount(Math.round(subtotal * rate), 'USD')}`
}
