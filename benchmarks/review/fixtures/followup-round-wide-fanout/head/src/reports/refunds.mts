import { formatAmount } from '../format/money.mts'

type Refund = { id: string; amount: number; currency: 'USD' | 'EUR' }

export function refundLine(refund: Refund): string {
  return `${refund.id} refunded ${formatAmount(refund.amount, refund.currency)}`
}
