import { parseArgs } from 'node:util'

import { ReviewError } from '../finding.mts'
import { defaultBenchDeps, type BenchDeps } from './cli.mts'
import { isCalendarDate } from './results-date.mts'
import { parseResults } from './results-record.mts'
import { renderResultsTable } from './results-table.mts'

/**
 * `code-reviewer bench-results --results FILE [--older-than DATE]`: print the Markdown table of
 * the recorded results, with `ceiling` and `stale` marks. It makes no model call.
 */
export async function runResultsCli(
  args: string[],
  deps: Pick<BenchDeps, 'exists' | 'readFile'> = defaultBenchDeps,
): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    options: { results: { type: 'string' }, 'older-than': { type: 'string' } },
  })
  const file = values.results
  if (file === undefined) throw new ReviewError('bench-results needs --results.')
  const olderThan = values['older-than']
  if (olderThan !== undefined && !isCalendarDate(olderThan))
    throw new ReviewError('bench-results --older-than must be a UTC date, YYYY-MM-DD.')
  if (!deps.exists(file)) throw new ReviewError(`${file}: no such results file`)
  process.stdout.write(
    `${renderResultsTable(parseResults(deps.readFile(file), file), olderThan)}\n`,
  )
  return 0
}
