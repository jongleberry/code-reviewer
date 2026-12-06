import { formatAmount } from '../format/money.mts'

export function csvRow(id: string, total: number): string {
  return [id, formatAmount(total, 'USD')].join(',')
}
