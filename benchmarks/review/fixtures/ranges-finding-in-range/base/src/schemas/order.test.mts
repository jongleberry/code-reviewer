import { expect, it } from 'vitest'

import { orderResponse } from './order.mts'

it('returns the order', () => {
  const order = { id: 'o1', status: 'open', totalCents: 1250 } as const
  expect(orderResponse(order)).toEqual(order)
})
