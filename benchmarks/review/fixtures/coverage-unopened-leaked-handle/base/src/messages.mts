import type { Report } from './types.mts'

export const summaryLine = (report: Report): string =>
  `Exported ${report.count} rows to ${report.path}`
