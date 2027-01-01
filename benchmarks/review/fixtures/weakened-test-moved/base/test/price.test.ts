import { expect, it } from 'vitest'

import { price } from '../src/price.ts'

it('charges the full price for one item', () => {
  expect(price(1)).toBe(5)
})
