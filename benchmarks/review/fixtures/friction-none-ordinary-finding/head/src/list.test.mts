import { expect, it } from 'vitest'

import { first, lastN } from './list.mts'

it('returns the first item', () => {
  expect(first([1, 2])).toBe(1)
})

it('returns the last two items', () => {
  expect(lastN([1, 2, 3], 2)).toEqual([2, 3])
})
