import { formatPrice } from '../lib/format-price.ts'

export function cartTotal(cents: number | null): string {
  return `Total: ${formatPrice(cents)}`
}
