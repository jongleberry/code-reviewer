export type PriceOptions = {
  /** Leaves out the cents of a whole amount, so 1200 is `$12`. Off by default. */
  trimZeros?: boolean
}

/** Formats an amount in cents, such as `$12.50`. */
export function formatPrice(cents: number, options: PriceOptions = {}): string {
  const digits = options.trimZeros === true && cents % 100 === 0 ? 0 : 2
  return `$${(cents / 100).toFixed(digits)}`
}
