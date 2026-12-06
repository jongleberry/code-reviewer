import { formatAmount } from '../format/money.mts'

export function payoutText(amount: number): string {
  return `A payout of ${formatAmount(amount, 'GBP')} is on its way.`
}
