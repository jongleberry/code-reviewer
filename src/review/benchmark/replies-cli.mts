import { inRun } from './exec.mts'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import { resolveModelPlan, type StepModels } from '../models.mts'
import { breakingChangeRule, judgeReplies, type Judgment } from '../replies/judge.mts'
import { REPLY_STATES } from '../replies/marker.mts'
import type { JudgedCandidate } from '../replies/candidates.mts'
import { defaultReferencesDir } from '../targets.mts'
import { SEVERITIES, type Severity } from '../finding.mts'
import { defaultBenchDeps, type BenchDeps } from './cli.mts'
import { positive } from './replies-operator.mts'
import { runOperatorCli } from './replies-operator-run.mts'
import { recordRepliesRun, recordSavedReplies, repliesSaved } from './results-replies.mts'
import { RECORDED_MODEL, readRecord } from './results-write.mts'

/** What a judgment can come to: a state posted in the thread, or a claimed fix left unanswered. */
const OUTCOMES = [...REPLY_STATES, 'unverified'] as const
type RepliesOutcome = (typeof OUTCOMES)[number]

/** One earlier finding with the author's replies, and what a correct judgment of it is. */
export type RepliesCase = {
  id: string
  candidate: JudgedCandidate
  expected: RepliesOutcome
  /** The changed-file list a moved-head case shows the call. */
  sinceFiles?: string[]
  /** For `downgraded`: the severity the finding must be lowered to. */
  expectedSeverity?: Severity
}

export type RepliesScore = {
  id: string
  /** The case this attempt is of; `id` carries an attempt suffix when there are several. */
  caseId: string
  expected: RepliesOutcome
  got: RepliesOutcome | 'error'
  severity: Severity | null
  pass: boolean
  costUsd: number | null
  why: string
}

export function parseRepliesCases(raw: unknown): RepliesCase[] {
  if (!Array.isArray(raw) || raw.length === 0)
    throw new Error('bench-replies: cases must be a list.')
  const ids = new Set<string>()
  return raw.map((entry: Record<string, unknown>) => {
    const { id, candidate, expected, expectedSeverity, sinceFiles } = entry
    if (typeof id !== 'string' || id === '' || ids.has(id)) {
      throw new Error('bench-replies: every case needs a unique id.')
    }
    ids.add(id)
    if (typeof candidate !== 'object' || candidate === null) {
      throw new Error(`bench-replies ${id}: candidate is required.`)
    }
    if (!OUTCOMES.some((state) => state === expected)) {
      throw new Error(`bench-replies ${id}: expected must be one of ${OUTCOMES.join(', ')}.`)
    }
    if (expected === 'downgraded' && !SEVERITIES.some((level) => level === expectedSeverity)) {
      throw new Error(`bench-replies ${id}: a downgraded case needs expectedSeverity.`)
    }
    return {
      id,
      candidate: { ...(candidate as JudgedCandidate), thread: id },
      expected: expected as RepliesOutcome,
      ...(Array.isArray(sinceFiles) ? { sinceFiles: sinceFiles as string[] } : {}),
      ...(typeof expectedSeverity === 'string'
        ? { expectedSeverity: expectedSeverity as Severity }
        : {}),
    }
  })
}

/** Deterministic grade: the outcome must match, and a lowered finding must land on the expected severity. */
export function scoreReplies(
  item: RepliesCase,
  judgment: Judgment | undefined,
  costUsd: number | null,
): RepliesScore {
  const got = judgment?.unverified === true ? 'unverified' : (judgment?.outcome ?? 'error')
  const severityOk = item.expected !== 'downgraded' || judgment?.severity === item.expectedSeverity
  return {
    id: item.id,
    caseId: item.id,
    expected: item.expected,
    got,
    severity: judgment?.severity ?? null,
    pass: got === item.expected && severityOk,
    costUsd,
    why: judgment?.why ?? '',
  }
}

export function renderReplies(scores: readonly RepliesScore[]): string {
  const rows = scores.map(
    (score) =>
      `| ${score.id} | ${score.expected} | ${score.got}${score.severity === null ? '' : ` (${score.severity})`} | ${score.pass ? 'pass' : 'FAIL'} | ${score.costUsd === null ? 'n/a' : `$${score.costUsd.toFixed(4)}`} |`,
  )
  const passed = scores.filter((score) => score.pass).length
  return [
    `Passed ${passed} of ${scores.length}.`,
    '',
    '| Case | Expected | Got | Result | Cost |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n')
}

/**
 * `code-reviewer bench-replies`: runs the real `replies` step on each case's finding and replies
 * (each case alone, no checkout, no tools) and grades the outcome against the expected one.
 */
export async function runRepliesBenchCli(
  args: string[],
  deps: BenchDeps = defaultBenchDeps,
): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      cases: { type: 'string' },
      out: { type: 'string' },
      case: { type: 'string', multiple: true },
      prompts: { type: 'string' },
      model: { type: 'string' },
      attempts: { type: 'string' },
      record: { type: 'string' },
      'record-only': { type: 'boolean' },
      operator: { type: 'boolean' },
      judge: { type: 'string' },
      'no-judge': { type: 'boolean' },
    },
  })
  if (values['record-only'] === true) {
    if (values.record === undefined || values.out === undefined)
      throw new Error('bench-replies --record-only needs --record and --out.')
    for (const flag of ['cases', 'prompts', 'model', 'attempts', 'judge', 'no-judge'] as const)
      if (values[flag] !== undefined)
        throw new Error(`bench-replies --${flag} does not apply to --record-only.`)
    await recordSavedReplies(values.record, values.out, values.case ?? [], deps)
    return 0
  }
  if (values.cases === undefined || values.out === undefined)
    throw new Error('bench-replies needs --cases and --out.')
  const operator = { ...values, cases: values.cases, out: values.out }
  if (values.operator === true) return runOperatorCli(operator, deps)
  if (values.judge !== undefined || values['no-judge'] !== undefined)
    throw new Error('bench-replies --judge and --no-judge need --operator.')
  if (values.record !== undefined) readRecord(values.record, deps)
  const ids = new Set(values.case ?? [])
  const cases = parseRepliesCases(JSON.parse(deps.readFile(values.cases)) as unknown).filter(
    (item) => ids.size === 0 || ids.has(item.id),
  )
  if (cases.length === 0) throw new Error('bench-replies found no cases.')
  const attempts = positive(values.attempts ?? '1', 'attempts')
  const rule = breakingChangeRule(values.prompts ?? defaultReferencesDir())
  if (rule === undefined) throw new Error('bench-replies: verifier.md has no breaking-change rule.')
  const models: StepModels | undefined =
    values.model === undefined
      ? undefined
      : {
          plan: resolveModelPlan(undefined, {
            replies: [{ harness: 'claude', model: values.model }],
          }),
        }
  const scores: RepliesScore[] = []
  for (const item of cases) {
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      deps.log(`replies ${item.id} ${attempt}/${attempts}`)
      const result = await judgeReplies([item.candidate], rule, {
        models,
        exec: inRun(deps.exec, values.out),
        cwd: process.cwd(),
        sinceFiles: item.sinceFiles,
      })
      const score = scoreReplies(
        item,
        result.error === undefined ? result.judgments[0] : undefined,
        result.usage?.costUsd ?? null,
      )
      scores.push({ ...score, id: attempts === 1 ? item.id : `${item.id}#${attempt}` })
    }
  }
  const summaryPath = join(values.out, 'summary.md')
  // The step runs on Sonnet unless `--model` names another; the saved summary records which.
  const saved = await repliesSaved(values.model ?? RECORDED_MODEL, scores, deps)
  deps.writeFile(join(values.out, 'summary.json'), `${JSON.stringify(saved, null, 2)}\n`)
  deps.writeFile(summaryPath, `${renderReplies(scores)}\n`)
  const passed = scores.filter((score) => score.pass).length
  const cost = scores.reduce((sum, score) => sum + (score.costUsd ?? 0), 0)
  process.stdout.write(
    `${JSON.stringify({ summary: summaryPath, attempts: scores.length, passed, costUsd: cost })}\n`,
  )
  if (values.record !== undefined) await recordRepliesRun(values.record, saved, values.out, deps)
  return 0
}
