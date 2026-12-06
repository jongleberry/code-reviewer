import { formatAmount } from '../format/money.mts'

import { DEFAULT_CURRENCY } from '../config/currency.mts'

export function footer(total: number): string {
  return `Page total ${formatAmount(total, DEFAULT_CURRENCY)}`
}
