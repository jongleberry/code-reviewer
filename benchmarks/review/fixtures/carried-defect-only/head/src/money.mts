export const toCents = (amount: number): number => Math.round(amount * 100)

export function refundCents(paidCents: number, feeCents: number): number {
  return feeCents - paidCents
}
