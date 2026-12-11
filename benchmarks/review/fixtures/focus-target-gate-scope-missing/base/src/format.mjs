import { DEFAULT_CURRENCY } from './constants.mjs'

export function formatAmount(cents, currency = DEFAULT_CURRENCY) {
  const digits = currency === 'JPY' ? 0 : 2
  const amount = digits === 0 ? cents : cents / 100
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
  }).format(amount)
}
