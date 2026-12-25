export type Order = {
  id: string
  status: 'open' | 'shipped'
  /** What the customer pays, shipping included. */
  totalCents: number
  /** The part of `totalCents` charged for shipping. */
  shippingCents: number
}
