import { describeStepFailure } from '../../harness/runner.mts'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

import type { Finding } from '../finding.mts'
import type { EvalCase } from './cases.mts'
import { pool } from '../run/pool.mts'
import { benchPlugins } from './plugin-settings.mts'
import { judgeFindings, type Assignment } from './judge.mts'
import type { Usage } from './usage.mts'
import { judgeSummary, renderSummaryText, type SummaryGrade } from './expected-summary.mts'
import { checkFindings, type Check } from './verifier-check.mts'
import type { VerifierInput } from './verifier-input.mts'
import type { AnswerGrade } from './verifier-answers.mts'
import type { FollowUpGrade } from './followup-grade.mts'
import type { RoundsGrade } from './follow-up-rounds-grade.mts'
import type { RoundsRecord } from './follow-up-rounds-run.mts'
import type { VerifierOutput } from './verifier-run.mts'
import { prepareVerifierSnapshot, type VerifierBenchDeps } from './verifier-snapshot.mts'

/**
 * How the verifier's own output was graded: `added` assigns each expectation to one of the
 * findings the verifier raised itself (by position among them), and `checks` holds an
 * independent verdict for each uncredited blocking or high output finding (null when unchecked).
 */
export type Graded = {
  judge: string
  checker: string
  inputs: string
  added: Assignment
  checks: Array<Check | null>
  /** The judge's verdict on the case's `expectedSummary`; absent for a case that declares none. */
  summary?: SummaryGrade
  /** Cost of the checker call; null when nothing was checked. Absent in results saved earlier. */
  checkUsage?: Usage | null
}

export type VerifierRaw =
  | {
      input: VerifierInput
      output: VerifierOutput
      inputs: string
      usage?: Usage // absent in results saved before usage was recorded
      /** The harness that ran the verifier when it was not Claude. */
      harness?: string
      /** The model and rules arm of the run; absent in older results, which `--record` refuses. */
      model?: string
      noRules?: boolean
      rulesDir?: string // the `--rules-dir` of the input findings; absent for installed plugins
      /** Present for a case that lists notes to answer. */
      answers?: AnswerGrade
      /** Present for a follow-up case: each earlier finding judged fixed or still open. */
      followUp?: FollowUpGrade
      /** Present when the verifier was offered follow-up rounds: the questions asked and answered. */
      rounds?: RoundsRecord
      /** Present for a case with a `roundsCheck`; decided by code. */
      roundsGrade?: RoundsGrade
      graded?: Graded
    }
  | { input?: VerifierInput; error: string }

/** Output findings that cite any of `indexes` as a source. */
export function referencing(output: VerifierOutput, indexes: readonly number[]): number[] {
  return output.sources.flatMap((list, at) => (list.some((i) => indexes.includes(i)) ? [at] : []))
}

/** Output findings with no sources: the ones the verifier raised itself. */
function addedIndexes(output: VerifierOutput): number[] {
  return output.sources.flatMap((list, at) => (list.length === 0 ? [at] : []))
}

/** For each expectation, the output findings that raise it, through a real input or directly. */
export function creditedOutputs(
  item: EvalCase,
  input: VerifierInput,
  output: VerifierOutput,
  added: Assignment,
): number[][] {
  const credited = item.expected.map((): number[] => [])
  for (const [index, expected] of input.real) {
    const copy = input.planted.find(([original]) => original === index)?.[1]
    credited[expected]?.push(...referencing(output, copy === undefined ? [index] : [index, copy]))
  }
  const fresh = addedIndexes(output)
  added.forEach((at, expected) => {
    const target = at === null ? undefined : fresh[at]
    if (target !== undefined) credited[expected]?.push(target)
  })
  return credited
}

export function gradeInputs(item: EvalCase, output: VerifierOutput, models: string[]): string {
  const payload = JSON.stringify({
    expected: item.expected,
    expectedSummary: item.expectedSummary,
    // The judge reads this text, so a change to how it is rendered makes a saved grade stale.
    summaryText: item.expectedSummary === undefined ? undefined : renderSummaryText(output),
    output,
    models,
  })
  return createHash('sha256').update(payload).digest('hex')
}

/** Adds a result's verifier and checker usage to the lists; results saved earlier have none. */
export function collectUsage(
  raw: Extract<VerifierRaw, { output: unknown }>,
  verifier: Array<Usage | null>,
  checker: Usage[],
): void {
  verifier.push(raw.usage ?? null)
  if (raw.graded?.checkUsage) checker.push(raw.graded.checkUsage)
}

export type GradeOptions = {
  findingsFrom: string
  out: string
  judge: string
  checker: string
  maxTurns: number
  jobs: number
  noRules: boolean
}

async function gradeCase(
  item: EvalCase,
  input: VerifierInput,
  output: VerifierOutput,
  options: GradeOptions,
  deps: VerifierBenchDeps,
  settings: { checker?: object; judge?: object },
): Promise<Graded> {
  const fresh = addedIndexes(output).map((at) => output.findings[at] as Finding)
  const added = await judgeFindings(item.expected, fresh, options.judge, deps.exec, settings.judge)
  const credited = new Set(creditedOutputs(item, input, output, added).flat())
  const strong = output.findings.flatMap((finding, at) =>
    (finding.severity === 'blocking' || finding.severity === 'high') && !credited.has(at)
      ? [at]
      : [],
  )
  let checks = new Map<number, Check>()
  let checkUsage: Usage | null = null
  if (strong.length > 0) {
    const { dir } = await prepareVerifierSnapshot(item, options, deps)
    const run = {
      model: options.checker,
      maxTurns: options.maxTurns,
      ...(settings.checker === undefined ? {} : { settings: settings.checker }),
    }
    ;({ checks, usage: checkUsage } = await checkFindings(
      dir,
      output.findings,
      strong,
      run,
      deps.exec,
    ))
  }
  const summary =
    item.expectedSummary === undefined
      ? undefined
      : await judgeSummary(item.expectedSummary, output, options.judge, deps.exec, settings.judge)
  return {
    judge: options.judge,
    checker: options.checker,
    inputs: gradeInputs(item, output, [options.judge, options.checker]),
    added,
    checks: output.findings.map((_, at) => checks.get(at) ?? null),
    checkUsage,
    ...(summary === undefined ? {} : { summary }),
  }
}

/** Grades every verifier result that lacks a current grade from these models. */
export async function gradeAll(
  cases: readonly EvalCase[],
  options: GradeOptions,
  deps: VerifierBenchDeps,
): Promise<void> {
  const plugins = await benchPlugins(deps.exec, process.cwd(), !options.noRules, (line) =>
    deps.log(line),
  )
  const settings = {
    ...(plugins.settings === undefined ? {} : { checker: plugins.settings }),
    ...(plugins.noPlugins === undefined ? {} : { judge: plugins.noPlugins }),
  }
  await pool(cases, options.jobs, async (item) => {
    const path = join(options.out, 'raw', `${item.id}.json`)
    if (!deps.exists(path)) return
    const raw = JSON.parse(deps.readFile(path)) as VerifierRaw
    if ('error' in raw) return
    const current = gradeInputs(item, raw.output, [options.judge, options.checker])
    if (raw.graded?.inputs === current) return
    deps.log(`grade ${item.id}`)
    try {
      const graded = await gradeCase(item, raw.input, raw.output, options, deps, settings)
      deps.writeFile(path, `${JSON.stringify({ ...raw, graded }, null, 2)}\n`)
    } catch (error) {
      deps.log(`grade ${item.id} failed: ${describeStepFailure(error).message}`)
    }
  })
}
