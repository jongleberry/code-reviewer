import { join } from 'node:path'

import type { EvalCase } from './cases.mts'
import type { BenchDeps } from './cli.mts'
import { otherHarness } from './harness-option.mts'
import type { Usage } from './usage.mts'
import { renderModelReports, summarizeByModel } from './model-usage.mts'
import {
  gradeVerdict,
  renderVerdicts,
  summarizeVerdicts,
  type VerdictGrade,
} from './expected-verdict.mts'
import type { VerifierRow } from './results-verifier.mts'
import {
  regradeRounds,
  renderRounds,
  summarizeRounds,
  type RoundsGrade,
} from './follow-up-rounds-grade.mts'
import { collectUsage, gradeInputs, type VerifierRaw } from './verifier-grade.mts'
import {
  renderVerifierTable,
  scoreVerifierCase,
  summarizeVerifier,
  type VerifierCaseScore,
} from './verifier-score.mts'

export function readRaw(path: string, deps: BenchDeps): VerifierRaw | undefined {
  return deps.exists(path) ? (JSON.parse(deps.readFile(path)) as VerifierRaw) : undefined
}

export function writeRaw(out: string, id: string, raw: VerifierRaw, deps: BenchDeps): void {
  deps.writeFile(join(out, 'raw', `${id}.json`), `${JSON.stringify(raw, null, 2)}\n`)
}

type SummaryOptions = {
  out: string
  judge: string
  checker: string
  noRules?: boolean
  harness?: string
}

/** Scores the saved results and writes `summary.json` and `summary.md` with the model usage. */
export function scoreAll(
  cases: EvalCase[],
  options: SummaryOptions,
  deps: BenchDeps,
  /** Called with each graded case, for `--record`. */
  collect?: (row: VerifierRow) => void,
): string {
  const scores: VerifierCaseScore[] = []
  const errors: string[] = []
  const verifierUsage: Array<Usage | null> = []
  const harnesses: Array<string | undefined> = []
  const checkerUsage: Usage[] = []
  const verdicts: Array<VerdictGrade | undefined> = []
  const roundsGrades: Array<RoundsGrade | undefined> = []
  for (const item of cases) {
    const raw = readRaw(join(options.out, 'raw', `${item.id}.json`), deps)
    if (raw === undefined) {
      verifierUsage.push(null)
      errors.push(`- ${item.id}: not run`)
      continue
    }
    if ('error' in raw) {
      verifierUsage.push(null)
      errors.push(`- ${item.id}: ${raw.error}`)
      continue
    }
    collectUsage(raw, verifierUsage, checkerUsage)
    harnesses.push(raw.harness)
    if (raw.graded?.inputs !== gradeInputs(item, raw.output, [options.judge, options.checker]))
      errors.push(`- ${item.id}: not graded`)
    else {
      const verdict = gradeVerdict(item, raw.output.findings, raw.output.questions)
      const score = scoreVerifierCase(
        item,
        raw.input,
        raw.output,
        raw.graded,
        raw.answers,
        raw.followUp,
      )
      verdicts.push(verdict)
      const roundsGrade = regradeRounds(item, raw)
      roundsGrades.push(roundsGrade)
      scores.push(score)
      collect?.({
        score,
        verdict,
        summary: raw.graded.summary,
        harness: raw.harness,
        model: raw.model,
        noRules: raw.noRules,
        roundsGrade,
        followUpRounds: raw.rounds?.limit,
      })
    }
  }
  const summary = summarizeVerifier(scores)
  const verdict = summarizeVerdicts(verdicts)
  const rounds = summarizeRounds(roundsGrades)
  // The flag, else what the saved results record, so a `--score-only` still labels a Codex row.
  const ranOn = otherHarness(options.harness) ?? harnesses.map(otherHarness).find(Boolean)
  const arm = options.noRules === true ? 'control' : 'with skills'
  const models = [
    ranOn === undefined
      ? summarizeByModel('verifier', arm, verifierUsage)
      : { ...summarizeByModel('verifier', arm, verifierUsage), harness: ranOn },
    // The checker runs only on cases with strong findings, so only its recorded runs are expected.
    summarizeByModel('checker', arm, checkerUsage),
  ]
  deps.writeFile(
    join(options.out, 'summary.json'),
    `${JSON.stringify({ summary, scores, errors, models, ...(verdict === undefined ? {} : { verdict }), ...(rounds.length === 0 ? {} : { rounds }) }, null, 2)}\n`,
  )
  const markdown = [
    `Labels judged by ${options.judge}; other blocking and high findings checked by ${options.checker}.`,
    ...(ranOn === undefined
      ? []
      : [
          `Harness: verifier on ${ranOn}; the judge and checker stay on Claude. Cost is not reported, so these rows are not comparable with Claude rows.`,
        ]),
    [
      renderVerifierTable(summary),
      ...renderVerdicts(verdict).map((line) => `\n${line}`),
      ...renderRounds(rounds).map((line, at) => (at === 0 ? `\n${line}` : line)),
    ].join('\n'),
    'Tokens by model (each figure is total / per run; Runs is using the model of covered of expected; the judge calls are not counted):',
    renderModelReports(models),
    ...(errors.length > 0 ? ['Errors:', errors.join('\n')] : []),
  ].join('\n\n')
  deps.writeFile(join(options.out, 'summary.md'), `${markdown}\n`)
  return markdown
}
