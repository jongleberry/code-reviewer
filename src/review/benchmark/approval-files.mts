import { join } from 'node:path'

import { renderApprovalSummary, tallyCase, type Attempt } from './approval-score.mts'
import type { EvalCase } from './cases.mts'
import type { BenchDeps } from './cli.mts'

type Saved = { out: string; attempts: number; model: string }

/** Where an attempt's result is saved. */
export const rawPath = (options: Pick<Saved, 'out'>, item: EvalCase, attempt: number): string =>
  join(options.out, 'raw', item.id, `${attempt}.json`)

export const readAttempt = (path: string, deps: BenchDeps): Attempt | null =>
  deps.exists(path) ? (JSON.parse(deps.readFile(path)) as Attempt) : null

/** Tallies the saved attempts, writes `summary.json` and `summary.md`, and returns the text. */
export function summarize(cases: readonly EvalCase[], options: Saved, deps: BenchDeps): string {
  const all: Array<Attempt | null> = []
  const tallies = cases.map((item) => {
    const attempts = Array.from({ length: options.attempts }, (_, at) =>
      readAttempt(rawPath(options, item, at + 1), deps),
    )
    all.push(...attempts)
    return tallyCase(item.id, attempts, item.expected.length)
  })
  const text = renderApprovalSummary(tallies, options.model, all)
  deps.writeFile(join(options.out, 'summary.json'), `${JSON.stringify({ tallies }, null, 2)}\n`)
  deps.writeFile(join(options.out, 'summary.md'), `${text}\n`)
  return text
}
