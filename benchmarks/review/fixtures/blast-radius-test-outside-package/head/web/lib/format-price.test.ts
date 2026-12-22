import { expect, it } from 'vitest'

import { formatPrice } from './format-price.ts'

it('formats cents as dollars', () => {
  expect(formatPrice(1250)).toBe('$12.50')
})

it('leaves an item with no price blank', () => {
  expect(formatPrice(null)).toBe('')
})
