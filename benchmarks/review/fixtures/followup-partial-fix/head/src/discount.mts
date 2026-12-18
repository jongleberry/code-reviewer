export function applyDiscount(priceCents: number, percent: number): number {
  const bounded = Math.min(Math.max(percent, 0), 100)
  return Math.round(priceCents * (1 - bounded / 100))
}

export function applyRebate(priceCents: number, percent: number): number {
  return Math.round(priceCents * (1 - percent / 100))
}
