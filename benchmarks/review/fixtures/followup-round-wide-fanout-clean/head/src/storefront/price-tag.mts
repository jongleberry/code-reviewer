import { formatAmount } from '../format/money.mts'

import { DEFAULT_CURRENCY } from '../config/currency.mts'

export function priceTag(minor: number): string {
  return formatAmount(minor, DEFAULT_CURRENCY)
}
