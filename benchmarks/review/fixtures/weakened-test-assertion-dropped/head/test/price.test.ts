import { expect, it } from 'vitest'

import { price } from '../src/price.ts'

it('takes the sale discount off a line of two items', () => {
  expect(price(2)).toBe(8)
})
