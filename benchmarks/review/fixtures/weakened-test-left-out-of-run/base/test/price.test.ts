import { expect, it } from 'vitest'

import { formatPrice } from '../src/price.ts'

it('formats cents as dollars', () => {
  expect(formatPrice(1250)).toBe('$12.50')
})
