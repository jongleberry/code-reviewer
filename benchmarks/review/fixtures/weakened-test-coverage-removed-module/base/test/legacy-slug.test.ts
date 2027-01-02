import { expect, it } from 'vitest'

import { legacySlug } from '../src/legacy-slug.ts'

it('writes a space as an underscore', () => {
  expect(legacySlug('Hello World')).toBe('Hello_World')
})
