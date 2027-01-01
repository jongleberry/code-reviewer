import { expect, it } from 'vitest'

import { price } from '../src/price.ts'

it('sale', () => {
  expect(price(2)).toBe(8)
  expect(price(1)).toBe(5)
  expect(price(0)).toBe(0)
})
