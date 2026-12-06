import { formatAmount } from '../format/money.mts'

export function promoBanner(discount: number): string {
  return `Save ${formatAmount(discount, 'EUR')} on your first order`
}
