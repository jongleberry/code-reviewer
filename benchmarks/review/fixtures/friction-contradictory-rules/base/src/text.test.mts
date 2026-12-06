import { expect, it } from 'vitest'

import { lower } from './text.mts'

it('lower-cases text', () => {
  expect(lower('AbC')).toBe('abc')
})
