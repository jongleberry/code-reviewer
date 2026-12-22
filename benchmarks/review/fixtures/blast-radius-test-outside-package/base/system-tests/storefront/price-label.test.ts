import { expect, it } from 'vitest'

import { formatPrice } from '../../web/lib/format-price.ts'

it('labels an item the API returns without a price', () => {
  const item = { name: 'Sticker', cents: null }
  expect(formatPrice(item.cents)).toBe('Free')
})
