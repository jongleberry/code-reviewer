import { expect, it } from 'vitest'

import { price } from '../src/price.ts'

it('charges the full price for one item', () => {
  expect(price(1)).toBe(5)
})

it('takes the sale discount off two items and charges nothing for an empty line', () => {
  expect([price(2), price(0)]).toEqual([8, 0])
})
