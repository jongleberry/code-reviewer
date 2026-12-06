import { formatAmount } from '../format/money.mts'

export function reminderBody(due: number): string {
  return `Your invoice of ${formatAmount(due)} is due.`
}
