import { formatAmount } from '../format/money.mts'

export function prorationNote(days: number, price: number): string {
  const share = Math.round((price * days) / 30)
  return `Prorated: ${formatAmount(share, 'USD')}`
}
