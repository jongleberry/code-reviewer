import { formatAmount } from '../format/money.mts'

export function weeklyLine(week: number, sales: number): string {
  return `Week ${week}: ${formatAmount(sales, 'USD')}`
}
