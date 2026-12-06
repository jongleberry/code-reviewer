/** Formats an amount of minor units, such as cents, for display in `currency`. */
export function formatAmount(minor: number, currency: string = 'USD'): string {
  const code = currency.toUpperCase()
  const value = (minor / 100).toFixed(2)
  return `${value} ${code}`
}
