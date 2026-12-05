import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'

import { describeStepFailure } from '../../harness/runner.mts'
import { pool } from '../run/pool.mts'
import { runApprovalCheck, stageRunFiles } from './approval-run.mts'
import { rawPath, readAttempt, summarize, type ApprovalItem } from './approval-files.mts'
import type { Attempt } from './approval-score.mts'
import { parseEvalCases, type ExpectedFinding } from './cases.mts'
import { caseRevision } from './fixture.mts'
import { judgeFindings } from './judge.mts'
import { benchPlugins } from './plugin-settings.mts'
import { NO_RULES } from './rules.mts'
import { CONTEXT_DIR } from './snapshot-context.mts'
import { stampResumedAttempt } from './results-approval.mts'
import { readRecord, recordStepRows } from './results-write.mts'
import { defaultVerifierDeps, type VerifierBenchDeps } from './verifier-snapshot.mts'

type Options = {
  prompts: string
  out: string
  cache: string
  model: string
  judge: string
  attempts: number
  jobs: number
  noRules: boolean
  record: boolean
}

const hash = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')

const positive = (value: string, name: string): number => {
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`bench-approval-check: --${name} must be a positive integer.`)
  return count
}

type Plugins = Awaited<ReturnType<typeof benchPlugins>>

async function runCase(
  item: ApprovalItem,
  options: Options,
  refute: string,
  plugins: Plugins,
  deps: VerifierBenchDeps,
): Promise<void> {
  const snapshot = await deps.prepare(item, options.cache, join(options.out, 'work'), deps.exec)
  const { dir } = snapshot
  const start = item.approvalCheck
  const rules = options.noRules ? NO_RULES : await deps.stageRules(item, snapshot)
  stageRunFiles(dir, deps)
  const inputs = hash({
    ...caseRevision(item),
    start,
    refute,
    model: options.model,
    settings: plugins.settings,
    rules,
  })
  const attempts = Array.from({ length: options.attempts }, (_, at) => at + 1)
  await pool(attempts, options.jobs, async (attempt) => {
    const path = rawPath(options, item, attempt)
    const saved = readAttempt(path, deps)
    if (saved !== null && 'check' in saved && saved.inputs === inputs)
      return stampResumedAttempt(path, saved, options, deps)
    deps.log(`approval check ${item.id} ${attempt}/${options.attempts}`)
    let result: Attempt
    try {
      const run = {
        dir,
        references: options.prompts,
        model: options.model,
        hasRules: deps.exists(join(dir, CONTEXT_DIR, 'rules', 'INDEX.md')),
      }
      const check = await runApprovalCheck(
        start,
        { ...run, ...(plugins.settings === undefined ? {} : { settings: plugins.settings }) },
        deps.exec,
      )
      result = { inputs, check, model: options.model, noRules: options.noRules }
    } catch (error) {
      result = { error: describeStepFailure(error).message }
    }
    deps.writeFile(path, `${JSON.stringify(result, null, 2)}\n`)
  })
}

/** Judges each finished attempt's added findings against the case's unwanted claims. */
async function gradeCase(
  item: ApprovalItem,
  options: Options,
  plugins: Plugins,
  deps: VerifierBenchDeps,
): Promise<void> {
  const attempts = Array.from({ length: options.attempts }, (_, at) => at + 1)
  await pool(attempts, options.jobs, async (attempt) => {
    const path = rawPath(options, item, attempt)
    const saved = readAttempt(path, deps)
    if (saved === null || 'error' in saved || saved.check.outcome === 'failed') return
    const { unwanted } = item.approvalCheck
    const { findings } = saved.check
    const key = hash({ unwanted, expected: item.expected, findings, judge: options.judge })
    if (saved.graded?.inputs === key) return
    deps.log(`judge ${item.id} ${attempt}/${options.attempts}`)
    const judge = async (claims: ExpectedFinding[]): Promise<boolean[]> =>
      (await judgeFindings(claims, findings, options.judge, deps.exec, plugins.noPlugins)).map(
        (match) => match !== null,
      )
    try {
      const graded = {
        judge: options.judge,
        inputs: key,
        raised: await judge(unwanted),
        found: await judge(item.expected),
      }
      deps.writeFile(path, `${JSON.stringify({ ...saved, graded }, null, 2)}\n`)
    } catch (error) {
      // The old grade was made for other claims or findings: leave the attempt ungraded, not stale.
      deps.writeFile(path, `${JSON.stringify({ ...saved, graded: undefined }, null, 2)}\n`)
      deps.log(`judge ${item.id} ${attempt} failed: ${describeStepFailure(error).message}`)
    }
  })
}

/**
 * `code-reviewer bench-approval-check`: runs the real approval check, with the `refute.md` in
 * `--prompts`, on a case's review that would Approve, and scores whether it added a finding the
 * case lists as unwanted. A model judge (`--judge`, never the model under test) matches claims.
 */
export async function runApprovalBenchCli(
  args: string[],
  deps: VerifierBenchDeps = defaultVerifierDeps,
): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      cases: { type: 'string' },
      prompts: { type: 'string' },
      out: { type: 'string' },
      cache: { type: 'string' },
      case: { type: 'string', multiple: true },
      model: { type: 'string' },
      judge: { type: 'string' },
      attempts: { type: 'string' },
      jobs: { type: 'string' },
      'score-only': { type: 'boolean' },
      'no-rules': { type: 'boolean' },
      record: { type: 'string' },
    },
  })
  const scoreOnly = values['score-only'] === true
  // A malformed record stops the command before any model call.
  if (values.record !== undefined) readRecord(values.record, deps)
  if (values.cases === undefined || values.out === undefined)
    throw new Error('bench-approval-check needs --cases and --out.')
  if (!scoreOnly && values.prompts === undefined)
    throw new Error('bench-approval-check needs --prompts.')
  const options: Options = {
    prompts: values.prompts ?? '',
    out: values.out,
    cache: values.cache ?? join(values.out, 'cache'),
    model: values.model ?? 'sonnet',
    judge: values.judge ?? 'opus',
    attempts: positive(values.attempts ?? '3', 'attempts'),
    jobs: positive(values.jobs ?? '3', 'jobs'),
    noRules: values['no-rules'] === true,
    record: values.record !== undefined,
  }
  if (options.judge === options.model)
    throw new Error('bench-approval-check: --judge must differ from --model.')
  const ids = new Set(values.case ?? [])
  const cases = parseEvalCases(
    JSON.parse(deps.readFile(values.cases)) as unknown,
    dirname(values.cases),
  ).filter(
    (item): item is ApprovalItem =>
      item.approvalCheck !== undefined && (ids.size === 0 || ids.has(item.id)),
  )
  if (cases.length === 0) throw new Error('bench-approval-check found no approvalCheck cases.')
  if (!scoreOnly) {
    const plugins = await benchPlugins(deps.exec, process.cwd(), !options.noRules, (line) =>
      deps.log(line),
    )
    const refute = deps.readFile(join(options.prompts, 'refute.md'))
    for (const item of cases) await runCase(item, options, refute, plugins, deps)
    for (const item of cases) await gradeCase(item, options, plugins, deps)
  }
  const { text, rows } = summarize(cases, options, deps, values.record !== undefined)
  process.stdout.write(`${text}\n`)
  if (values.record !== undefined)
    await recordStepRows(values.record, rows, 'noRules', options.out, deps)
  return 0
}
