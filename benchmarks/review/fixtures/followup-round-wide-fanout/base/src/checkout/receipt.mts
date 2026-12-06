import { formatAmount } from '../format/money.mts'

type Order = { total: number; currency: 'USD' | 'EUR' | 'GBP' }

export function receiptTotal(order: Order): string {
  return `Total ${formatAmount(order.total, order.currency)}`
}
