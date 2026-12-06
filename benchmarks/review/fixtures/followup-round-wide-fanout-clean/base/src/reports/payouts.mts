import { formatAmount } from '../format/money.mts'

export function payoutLine(id: string, amount: number): string {
  return `${id}: ${formatAmount(amount, 'GBP')}`
}
