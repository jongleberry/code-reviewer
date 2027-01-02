/** The same day next month, or that month's last day when it is shorter. Dates are `YYYY-MM-DD`. */
export function nextBillingDate(date: string): string {
  const next = new Date(`${date}T00:00:00Z`)
  next.setUTCMonth(next.getUTCMonth() + 1)
  return next.toISOString().slice(0, 10)
}
