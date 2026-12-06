export type Discount = { code: string; percent: number }

export function discountMap(discounts: Discount[]): Map<string, number> {
  return new Map(discounts.map((discount) => [discount.code, discount.percent]))
}

export function discountFor(map: Map<string, number>, code: string): number {
  return map.get(code) ?? 0
}
