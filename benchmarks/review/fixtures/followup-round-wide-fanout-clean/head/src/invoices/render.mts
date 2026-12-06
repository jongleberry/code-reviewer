import { formatAmount } from '../format/money.mts'

type Invoice = { number: string; total: number; currency: 'USD' | 'EUR' | 'GBP' }

export function renderInvoice(invoice: Invoice): string {
  return `${invoice.number}: ${formatAmount(invoice.total, invoice.currency)}`
}
