export type Order = {
  id: string
  status: 'open' | 'shipped'
  /** What the customer pays, shipping included. */
  totalCents: number
  /** The part of `totalCents` charged for shipping; null on orders placed before it was stored. */
  shippingCents: number | null
}
