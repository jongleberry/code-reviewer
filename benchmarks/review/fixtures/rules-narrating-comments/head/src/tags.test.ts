import { expect, it } from 'vitest'
import { uniqueTags } from './tags.ts'

it('returns nothing for no tags', () => {
  expect(uniqueTags([])).toEqual([])
})

it('drops repeated tags and keeps order', () => {
  expect(uniqueTags(['a', 'b', 'a'])).toEqual(['a', 'b'])
})
