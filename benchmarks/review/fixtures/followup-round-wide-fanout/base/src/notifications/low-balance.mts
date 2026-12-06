import { formatAmount } from '../format/money.mts'

export function lowBalanceText(balance: number, threshold: number): string {
  return `Balance ${formatAmount(balance)} is below ${formatAmount(threshold)}.`
}
