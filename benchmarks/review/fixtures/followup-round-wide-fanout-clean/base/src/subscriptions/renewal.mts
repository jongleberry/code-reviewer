import { formatAmount } from '../format/money.mts'

type Plan = { name: string; price: number; currency: 'USD' | 'EUR' | 'GBP' }

export function renewalNotice(plan: Plan): string {
  return `${plan.name} renews at ${formatAmount(plan.price, plan.currency)}`
}
