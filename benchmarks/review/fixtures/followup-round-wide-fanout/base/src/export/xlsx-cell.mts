import { formatAmount } from '../format/money.mts'

export function xlsxCell(total: number, code: 'USD' | 'GBP'): { v: string } {
  return { v: formatAmount(total, code) }
}
