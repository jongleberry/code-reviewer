import { expect, it } from 'vitest'

import { parseTags } from '../src/parse-tags.ts'

it('reads a list of tags', () => {
  expect(parseTags('red, green')).toEqual(['red', 'green'])
})
