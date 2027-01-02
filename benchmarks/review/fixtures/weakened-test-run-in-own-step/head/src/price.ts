/** Formats an amount in cents, such as `$12.50`. */
export function formatPrice(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}
