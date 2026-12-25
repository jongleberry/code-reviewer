import { expect, it } from 'vitest'

import { orderResponse } from './order.mts'

it('returns the order with its shipping', () => {
  const order = { id: 'o1', status: 'open', totalCents: 1250, shippingCents: 499 } as const
  expect(orderResponse(order)).toEqual(order)
})
