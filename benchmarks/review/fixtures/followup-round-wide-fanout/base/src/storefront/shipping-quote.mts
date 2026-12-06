import { formatAmount } from '../format/money.mts'

export function shippingQuote(zone: 'domestic' | 'abroad'): string {
  return formatAmount(zone === 'domestic' ? 500 : 1800, 'USD')
}
