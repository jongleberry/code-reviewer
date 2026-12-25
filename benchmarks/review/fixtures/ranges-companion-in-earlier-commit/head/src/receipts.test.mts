import { expect, it } from 'vitest'

import { receiptLines } from './receipts.mts'

it('prints the order, its shipping and its total', () => {
  const order = { id: 'o1', status: 'open', totalCents: 1250, shippingCents: 499 } as const
  expect(receiptLines(order)).toEqual(['Order o1', 'Shipping $4.99', 'Total $12.50'])
})

it('leaves shipping out when it was not stored', () => {
  const order = { id: 'o2', status: 'shipped', totalCents: 1250, shippingCents: null } as const
  expect(receiptLines(order)).toEqual(['Order o2', 'Total $12.50'])
})
