import { expect, it } from 'vitest'

import { first } from './list.mts'

it('returns the first item', () => {
  expect(first([1, 2])).toBe(1)
})
