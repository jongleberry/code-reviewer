import type { Report } from './types.mts'

export const summaryLine = (report: Report): string =>
  `Exported ${report.count} ${report.count === 1 ? 'row' : 'rows'} to ${report.path}`
