import type { FocusCaseScore, FocusSummary } from './focus-score.mts'
import { renderModelReports, type ModelReport } from './model-usage.mts'

const percent = (passed: number, total: number) =>
  total === 0 ? 'n/a' : `${Math.round((100 * passed) / total)}%`

const dollars = (value: number | null, partial?: true) =>
  value === null ? 'n/a' : `$${value.toFixed(2)}${partial ? ' (partial)' : ''}`

/** Renders `summary.md`: totals, per-case table, every wrong point with its basis, and model usage. */
export function renderFocus(
  scores: readonly FocusCaseScore[],
  summary: FocusSummary,
  models: ModelReport,
): string {
  const rows = scores.map((score) => {
    const status = score.notRun
      ? 'not run'
      : score.error !== undefined
        ? 'error'
        : score.passed === score.total
          ? 'pass'
          : 'fail'
    const correct =
      score.notRun || score.error !== undefined ? '-' : `${score.passed} of ${score.total}`
    return `| ${score.id} | ${correct} | ${score.findings} | ${dollars(score.costUsd, score.partialCost)} | ${status} |`
  })
  const wrong = scores.flatMap((score) =>
    score.points
      .filter((point) => !point.pass)
      .map((point) => {
        const extra = point.findingViolation
          ? `; returned ${score.findings} finding(s), expected ${score.findings > 0 ? '0' : 'at least 1'}`
          : point.basisViolation
            ? '; the basis does not match the expected pattern'
            : ''
        return `- ${score.id}[${point.index}] "${point.point}": expected \`${point.expectedStatus}\`, got \`${point.returnedStatus}\`${extra}. Basis: ${point.basis}`
      }),
  )
  const problems = scores.flatMap((score) => [
    ...(score.error === undefined ? [] : [`- ${score.id}: ${score.error}`]),
    ...(score.notRun ? [`- ${score.id}: not run`] : []),
  ])
  return [
    '## Totals',
    [
      `- Cases: ${summary.cases} (${summary.scored} scored)`,
      `- Points correct: ${summary.passed} of ${summary.total} (${percent(summary.passed, summary.total)})`,
      `- Errors: ${summary.errors}; not run: ${summary.notRun}`,
      `- Cost: ${dollars(summary.costUsd, summary.partialCost)}`,
    ].join('\n'),
    '## Per case',
    [
      '| Case | Correct | Findings | Cost | Status |',
      '| --- | --- | ---: | ---: | --- |',
      ...rows,
    ].join('\n'),
    ...(wrong.length > 0 ? ['## Wrong points', wrong.join('\n')] : []),
    '## Tokens by model',
    renderModelReports([models]),
    ...(problems.length > 0 ? ['## Errors', problems.join('\n')] : []),
  ].join('\n\n')
}
