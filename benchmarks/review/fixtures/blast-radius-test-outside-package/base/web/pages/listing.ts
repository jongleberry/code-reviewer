import { formatPrice } from '../lib/format-price.ts'

export function listingRow(item: { name: string; cents: number | null }): string {
  const badge = item.cents === null ? '[free badge]' : ''
  return [item.name, badge, formatPrice(item.cents)].filter(Boolean).join(' ')
}
