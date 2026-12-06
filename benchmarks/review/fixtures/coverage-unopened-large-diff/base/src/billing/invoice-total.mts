import { logger } from '../logger.mts'

export type Line = {
  description: string
  unitCents: number
  quantity: number
  discountCents?: number
}

export function lineTotal(line: Line): number {
  const gross = line.unitCents * line.quantity
  return Math.max(0, gross - (line.discountCents ?? 0))
}

export function subtotal(lines: readonly Line[]): number {
  return lines.reduce((sum, line) => sum + lineTotal(line), 0)
}

export type Totals = { subtotal: number; tax: number; total: number }

/** Totals in cents; tax is rounded once on the subtotal, not per line. */
export function invoiceTotals(lines: readonly Line[], taxRate: number): Totals {
  if (taxRate < 0 || taxRate > 1) {
    logger.error('tax rate out of range', { taxRate })
    throw new RangeError('taxRate must be between 0 and 1')
  }
  const base = subtotal(lines)
  const tax = Math.round(base * taxRate)
  return { subtotal: base, tax, total: base + tax }
}

export function formatCents(cents: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100)
}

export function describeTotals(totals: Totals): string {
  return `${formatCents(totals.subtotal)} + ${formatCents(totals.tax)} tax = ${formatCents(totals.total)}`
}
