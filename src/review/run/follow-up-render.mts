import type { FollowUpReport } from './follow-up-step.mts'

const quote = (text: string) => text.replaceAll('\n', ' ')

/** The report section on follow-up rounds: how many ran, the questions asked and whether each was answered, and the cost. */
export function renderFollowUps(report: FollowUpReport | undefined): string[] {
  if (report === undefined) return []
  const head = '### Follow-up rounds'
  if (report.limit === 0) return [`${head}\n\nSwitched off.`]
  const cost =
    report.costUsd === null
      ? 'unknown'
      : `$${report.costUsd.toFixed(2)}${report.partialCost ? ' (partial)' : ''}`
  const lines = [
    `Ran ${report.rounds} of at most ${report.limit} round${report.limit === 1 ? '' : 's'}, ${report.questions.length} question${report.questions.length === 1 ? '' : 's'} to subagents, cost ${cost}.`,
    ...report.questions.map(
      (one) =>
        `- Round ${one.round}: ${quote(one.question)} (${one.paths.map((path) => `\`${path}\``).join(', ')}) — ${one.answered ? 'answered' : `no answer: ${one.error as string}`}`,
    ),
  ]
  return [`${head}\n\n${lines.join('\n')}`]
}
