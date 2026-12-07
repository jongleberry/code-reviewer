import type { ArmSummary } from './excerpts-arm.mts'

export const armLabel = (report: ReadonlyArray<{ arm: ArmSummary }>) =>
  [...new Set(report.map((entry) => entry.arm.excerpts).filter((arm) => arm !== null))].join(', ')

export const armName = (noRules: boolean) => (noRules ? 'control' : 'with skills')
