import { expect, it } from 'vitest'

import { formatPrice } from '../src/format-price.ts'

it('formats cents as dollars', () => {
  expect(formatPrice(1250)).toBe('$12.50')
})

it('leaves out the cents of a whole amount when asked', () => {
  expect(formatPrice(1200, { trimZeros: true })).toBe('$12')
  expect(formatPrice(1250, { trimZeros: true })).toBe('$12.50')
})

it('keeps the cents by default', () => {
  expect(formatPrice(1200)).toBe('$12.00')
})
