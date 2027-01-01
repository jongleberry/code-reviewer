import { join } from 'node:path'

import type { BenchDeps } from './cli.mts'
import type { EvalCase } from './cases.mts'
import type { FocusCasePoint } from './focus-case.mts'
import { renderFocus } from './focus-render.mts'
import {
  scoreFocusCase,
  summarizeFocus,
  type FocusCaseScore,
  type FocusRawResult,
} from './focus-score.mts'
import { summarizeByModel } from './model-usage.mts'
import { focusMeasured } from './results-focus.mts'
import type { Measured } from './results-write.mts'
import { assertOneRulesSource, rulesDirNote } from './rules-dir.mts'
import type { Usage } from './usage.mts'

export type FocusCase = EvalCase & { focus: FocusCasePoint[] }

export const rawPath = (out: string, id: string) => join(out, 'raw', `${id}.json`)

/**
 * Scores the saved results and writes `summary.json` and `summary.md`; returns the totals line and
 * each scored case's counts for `--record`.
 */
export function scoreAll(
  cases: readonly FocusCase[],
  out: string,
  deps: BenchDeps,
): { line: string; measured: Measured[] } {
  const scores: FocusCaseScore[] = []
  const usages: Usage[] = []
  const runs: Array<Usage | null> = []
  const measured: Measured[] = []
  const sources: Array<string | undefined> = []
  for (const item of cases) {
    const file = rawPath(out, item.id)
    const raw = deps.exists(file) ? (JSON.parse(deps.readFile(file)) as FocusRawResult) : undefined
    runs.push(raw?.usage ?? null)
    if (raw !== undefined) sources.push(raw.rulesDir)
    if (raw?.usage !== undefined && raw.usage !== null) usages.push(raw.usage)
    const score = scoreFocusCase(item.id, item.focus, raw)
    scores.push(score)
    const counts = focusMeasured(score, raw)
    if (counts !== undefined) measured.push(counts)
  }
  assertOneRulesSource(`The focus results in ${out}`, sources)
  const rulesDir = sources[0]
  const summary = summarizeFocus(scores, usages)
  const models = summarizeByModel('focus', null, runs)
  const report = renderFocus(scores, summary, models)
  deps.writeFile(
    join(out, 'summary.json'),
    `${JSON.stringify({ summary, scores, models: [models], ...(rulesDir === undefined ? {} : { rulesDir, override: true }) }, null, 2)}\n`,
  )
  const summaryPath = join(out, 'summary.md')
  deps.writeFile(
    summaryPath,
    `${rulesDir === undefined ? '' : `${rulesDirNote(rulesDir)}\n\n`}${report}\n`,
  )
  return {
    line: JSON.stringify({
      summary: summaryPath,
      ...summary,
      ...(rulesDir === undefined ? {} : { rulesDir }),
    }),
    measured,
  }
}
