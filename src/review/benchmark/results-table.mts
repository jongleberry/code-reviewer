import type { Entry, ResultsRecord } from './results-record.mts'

/** The arms the suite compares first; any other arm follows, sorted. */
const FIRST_ARMS = ['with-skills', 'no-rules']

function cell(entry: Entry | undefined): string {
  if (entry === undefined) return '-'
  const verdict =
    entry.verdict === undefined ? '' : `, verdict ${entry.verdict.passed}/${entry.verdict.total}`
  return `${entry.passed}/${entry.total} in ${entry.attempts} attempt${entry.attempts === 1 ? '' : 's'}${verdict}, ${entry.date} ${entry.commit}`
}

const atTop = (entry: Entry | undefined): boolean =>
  entry !== undefined &&
  entry.total > 0 &&
  entry.passed === entry.total &&
  (entry.verdict === undefined || entry.verdict.passed === entry.verdict.total)

/**
 * One row per case and step, the arms side by side. `ceiling` marks a row whose with-skills and
 * no-rules arms are both at the top; `stale` marks a row with an arm measured before `olderThan`
 * (a UTC date, YYYY-MM-DD). No model is called.
 */
export function renderResultsTable(record: ResultsRecord, olderThan?: string): string {
  const rows = Object.entries(record.cases)
    .toSorted(([left], [right]) => left.localeCompare(right))
    .flatMap(([id, steps]) =>
      Object.entries(steps)
        .toSorted(([left], [right]) => left.localeCompare(right))
        .map(([step, arms]) => ({ id, step, arms })),
    )
  if (rows.length === 0) return 'No results recorded.'
  const present = new Set(rows.flatMap((row) => Object.keys(row.arms)))
  const arms = [
    ...FIRST_ARMS.filter((arm) => present.has(arm)),
    ...[...present].filter((arm) => !FIRST_ARMS.includes(arm)).toSorted(),
  ]
  const lines = rows.map(({ id, step, arms: entries }) => {
    const notes = [
      ...(atTop(entries['with-skills']) && atTop(entries['no-rules']) ? ['ceiling'] : []),
      ...(olderThan !== undefined && Object.values(entries).some((entry) => entry.date < olderThan)
        ? ['stale']
        : []),
    ]
    return `| ${[id, step, ...arms.map((arm) => cell(entries[arm])), notes.join(', ')].join(' | ')} |`
  })
  return [
    `| ${['Case', 'Step', ...arms, 'Notes'].join(' | ')} |`,
    `| ${['---', '---', ...arms.map(() => '---'), '---'].join(' | ')} |`,
    ...lines,
  ].join('\n')
}
