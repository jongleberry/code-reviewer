/** The fixed monthly payment that repays a loan, in dollars. `annualRate` is a fraction, such as 0.065. */
export function monthlyPayment(principal: number, annualRate: number, months: number): number {
  const rate = Number((annualRate / 12).toFixed(4))
  return (principal * rate) / (1 - (1 + rate) ** -months)
}
