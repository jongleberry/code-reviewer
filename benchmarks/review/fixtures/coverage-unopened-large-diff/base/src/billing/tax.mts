import { logger } from '../logger.mts'

export type TaxRule = { region: string; rate: number; appliesToShipping: boolean }

const RULES: TaxRule[] = [
  { region: 'US-CA', rate: 0.0725, appliesToShipping: false },
  { region: 'US-NY', rate: 0.04, appliesToShipping: true },
  { region: 'DE', rate: 0.19, appliesToShipping: true },
]

export function ruleFor(region: string): TaxRule | undefined {
  return RULES.find((rule) => rule.region === region.toUpperCase())
}

export function taxCents(region: string, goodsCents: number, shippingCents: number): number {
  const rule = ruleFor(region)
  if (rule === undefined) {
    logger.warn('no tax rule for region', { region })
    return 0
  }
  const taxable = goodsCents + (rule.appliesToShipping ? shippingCents : 0)
  return Math.round(taxable * rule.rate)
}

export function regions(): string[] {
  return RULES.map((rule) => rule.region).sort()
}

export function effectiveRate(region: string, goodsCents: number, shippingCents: number): number {
  const total = goodsCents + shippingCents
  return total === 0 ? 0 : taxCents(region, goodsCents, shippingCents) / total
}
