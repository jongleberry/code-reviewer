import { expect, it } from 'vitest'

import { lower, slugify } from './text.mts'

it('lower-cases text', () => {
  expect(lower('AbC')).toBe('abc')
})

it('turns a title into a slug', () => {
  expect(slugify('  Hello, World! ')).toBe('hello-world')
})
