export type Discount = { code: string; percent: number }

export function discountFor(discounts: Discount[], code: string): number {
  for (const discount of discounts) {
    if (discount.code === code) return discount.percent
  }
  return 0
}
