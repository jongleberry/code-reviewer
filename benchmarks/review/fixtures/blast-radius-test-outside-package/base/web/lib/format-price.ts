/** The price shown to a shopper. */
export function formatPrice(cents: number | null): string {
  if (cents === null) return 'Free'
  return `$${(cents / 100).toFixed(2)}`
}
