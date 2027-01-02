import { expect, it } from 'vitest'

import { parseTags } from '../src/parse-tags.ts'

it('reads a list of tags', () => {
  expect(parseTags('red, green')).toEqual(['red', 'green'])
})

it('accepts a comma after the last tag', () => {
  expect(parseTags('red, green,')).toEqual(['red', 'green'])
})

it('rejects an empty tag inside the list', () => {
  expect(() => parseTags('red,,green')).toThrow('Empty tag')
})
