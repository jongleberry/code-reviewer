import type { ReportData } from './report.mts'
import { renderCoverage } from './coverage-render.mts'
import { NOT_CUT_OFF, type CompletionReport } from './completion-step.mts'

const list = (paths: readonly string[]) => paths.map((path) => `\`${path}\``).join(', ')

/** The report section on the completion pass: absent when no pillar was cut off; else what it read, what it recovered, what stayed unread and its cost. */
export function renderCompletion(completion: CompletionReport | undefined): string[] {
  if (completion === undefined || completion.reason === NOT_CUT_OFF) return []
  const head = '### Completion pass'
  if (!completion.ran) {
    const unread = completion.unread.length === 0 ? '' : `\nNot read: ${list(completion.unread)}.`
    return [`${head}\n\nDid not run: ${completion.reason}.${unread}`]
  }
  const cost =
    completion.costUsd === null
      ? 'unknown'
      : `$${completion.costUsd.toFixed(2)}${completion.partialCost ? ' (partial)' : ''}`
  const lines = [
    `Ran ${completion.subagents} subagent${completion.subagents === 1 ? '' : 's'} for ${completion.pillars.join(', ')}, cost ${cost}.`,
    `Recovered: ${completion.recovered.length === 0 ? 'none' : completion.recovered.join(', ')}.`,
    ...(completion.unread.length === 0 ? [] : [`Not read: ${list(completion.unread)}.`]),
  ]
  return [`${head}\n\n${lines.join('\n')}`]
}

/** The report sections on the passes that follow the pillars: coverage, then completion. */
export const renderPasses = (data: Pick<ReportData, 'coverage' | 'completion'>): string[] => [
  ...renderCoverage(data.coverage),
  ...renderCompletion(data.completion),
]
