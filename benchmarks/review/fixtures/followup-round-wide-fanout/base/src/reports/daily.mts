import { formatAmount } from '../format/money.mts'

export function dailyLine(day: string, sales: number): string {
  return `${day}: ${formatAmount(sales, 'USD')}`
}
