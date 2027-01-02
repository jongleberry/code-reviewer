import { expect, it } from 'vitest'

import { csvLine } from '../../src/export/csv.ts'

it('quotes a field with a comma', () => {
  expect(csvLine(['Lamp, blue', '2'])).toBe('"Lamp, blue",2')
})

it('doubles the quotes inside a field', () => {
  expect(csvLine(['13" screen'])).toBe('"13"" screen"')
})
