const UNIT_PRICE = 5
const SALE_MINIMUM = 2
const SALE_DISCOUNT = 2

/** The price of a cart line in dollars. An empty line is free, and a sale starts at two items. */
export function price(quantity: number): number {
  if (quantity === 0) return 0
  const full = quantity * UNIT_PRICE
  return quantity >= SALE_MINIMUM ? full - SALE_DISCOUNT : full
}
