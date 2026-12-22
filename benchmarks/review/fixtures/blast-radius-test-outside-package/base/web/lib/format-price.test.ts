import { expect, it } from 'vitest'

import { formatPrice } from './format-price.ts'

it('formats cents as dollars', () => {
  expect(formatPrice(1250)).toBe('$12.50')
})

it('labels an item with no price', () => {
  expect(formatPrice(null)).toBe('Free')
})
