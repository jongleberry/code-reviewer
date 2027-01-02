import { expect, it } from 'vitest'

import { mean } from '../src/mean.ts'

it('averages a day of readings', () => {
  expect(mean(Array.from({ length: 1_000_000 }, () => 0.1))).toBeCloseTo(0.1, 11)
})
