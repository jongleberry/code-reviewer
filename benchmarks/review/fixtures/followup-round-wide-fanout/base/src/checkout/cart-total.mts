import { formatAmount } from '../format/money.mts'

import { DEFAULT_CURRENCY } from '../config/currency.mts'

export function cartTotal(lines: number[]): string {
  return formatAmount(
    lines.reduce((sum, line) => sum + line, 0),
    DEFAULT_CURRENCY,
  )
}
