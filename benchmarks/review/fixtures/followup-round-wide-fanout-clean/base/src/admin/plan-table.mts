import { formatAmount } from '../format/money.mts'

const PLANS = [
  { name: 'Basic', price: 900 },
  { name: 'Team', price: 4900 },
]

export function planRows(): string[] {
  return PLANS.map((plan) => `${plan.name}: ${formatAmount(plan.price)}`)
}
