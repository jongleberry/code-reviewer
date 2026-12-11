import { CURRENCIES, MAX_LINE_ITEMS } from '../constants.mjs'

export function createInvoice({ customerId, currency, lines }) {
  if (!CURRENCIES.includes(currency)) throw new Error(`unsupported currency ${currency}`)
  if (lines.length === 0 || lines.length > MAX_LINE_ITEMS) {
    throw new Error(`an invoice has 1 to ${MAX_LINE_ITEMS} lines`)
  }
  const total = lines.reduce((sum, line) => sum + line.quantity * line.unitCents, 0)
  return { customerId, currency, lines, total, status: 'open' }
}

export function voidInvoice(invoice) {
  if (invoice.status !== 'open') throw new Error(`cannot void a ${invoice.status} invoice`)
  return { ...invoice, status: 'void' }
}
