import { expect, it } from 'vitest'

import { monthlyPayment } from '../src/monthly-payment.ts'

it("matches the payment on the lender's schedule", () => {
  expect(monthlyPayment(200_000, 0.065, 360)).toBeCloseTo(1264.14, -1)
})
