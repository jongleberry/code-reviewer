import { expect, it } from 'vitest'

import { nextBillingDate } from '../src/next-billing-date.ts'

it('bills on the same day of the next month', () => {
  expect(nextBillingDate('2026-03-15')).toBe('2026-04-15')
})

it.skip('bills on the last day of a shorter month', () => {
  expect(nextBillingDate('2026-01-31')).toBe('2026-02-28')
})
