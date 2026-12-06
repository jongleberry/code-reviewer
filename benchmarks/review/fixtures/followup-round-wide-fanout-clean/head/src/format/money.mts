const ISO_CODE = /^[A-Z]{3}$/

/** Formats an amount of minor units, such as cents, for display in `currency`, an upper-case ISO 4217 code. */
export function formatAmount(minor: number, currency: string = 'USD'): string {
  if (!ISO_CODE.test(currency)) throw new RangeError(`not an ISO 4217 code: ${currency}`)
  const value = (minor / 100).toFixed(2)
  return `${value} ${currency}`
}
