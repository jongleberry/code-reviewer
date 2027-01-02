import { expect, it } from 'vitest'

import { slug } from '../src/slug.ts'

it('joins the words with a dash', () => {
  expect(slug('  Hello, World! ')).toBe('hello-world')
})
