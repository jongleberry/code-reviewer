import { formatAmount } from '../format/money.mts'

export function balanceLine(balance: number): string {
  return `Balance: ${formatAmount(balance, 'USD')}`
}
