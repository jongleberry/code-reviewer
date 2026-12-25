import { expect, it } from 'vitest'

import { receiptLines } from './receipts.mts'

it('prints the order and its total', () => {
  expect(receiptLines({ id: 'o1', status: 'open', totalCents: 1250 })).toEqual([
    'Order o1',
    'Total $12.50',
  ])
})
