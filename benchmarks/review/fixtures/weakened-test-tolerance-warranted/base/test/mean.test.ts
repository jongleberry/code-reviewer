import { expect, it } from 'vitest'

import { mean } from '../src/mean.ts'

it('averages the readings', () => {
  expect(mean(Array.from({ length: 10 }, () => 0.1))).toBeCloseTo(0.1, 12)
})
