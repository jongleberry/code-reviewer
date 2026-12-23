const PRICE = /^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{2})?$/u

/** The price in whole cents, such as 125000 for `$1,250.00`. */
export function parsePrice(text: string): number {
  return PRICE.test(text) ? Math.round(Number(text.replace(/[$,]/gu, '')) * 100) : Number.NaN
}
