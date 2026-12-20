import { expect, it } from 'vitest'
import { parseLimit } from './limit.ts'

it('caps the limit at 100', () => {
  expect(parseLimit('500')).toBe(100)
})

it('rejects a number from an untyped caller', () => {
  // @ts-expect-error -- the type forbids a number; this test passes one on purpose to check the runtime guard
  expect(() => parseLimit(42)).toThrow(TypeError)
})
