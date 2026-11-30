import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'

import { describeStepFailure } from '../../harness/runner.mts'
import { pool } from '../run/pool.mts'
import { runApprovalCheck, stageRunFiles } from './approval-run.mts'
import { renderApprovalSummary, tallyCase, type Attempt } from './approval-score.mts'
import { parseEvalCases, type EvalCase } from './cases.mts'
import { defaultBenchDeps, type BenchDeps } from './cli.mts'
import { caseRevision } from './fixture.mts'
import { judgeFindings } from './judge.mts'
import { benchPlugins } from './plugin-settings.mts'

type Options = {
  prompts: string
  out: string
  cache: string
  model: string
  judge: string
  attempts: number
  jobs: number
}

const hash = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')

const positive = (value: string, name: string): number => {
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`bench-approval-check: --${name} must be a positive integer.`)
  return count
}

const rawPath = (options: Options, item: EvalCase, attempt: number): string =>
  join(options.out, 'raw', item.id, `${attempt}.json`)

const readAttempt = (path: string, deps: BenchDeps): Attempt | null =>
  deps.exists(path) ? (JSON.parse(deps.readFile(path)) as Attempt) : null

type Plugins = Awaited<ReturnType<typeof benchPlugins>>

async function runCase(
  item: EvalCase,
  options: Options,
  refute: string,
  plugins: Plugins,
  deps: BenchDeps,
): Promise<void> {
  const start = item.approvalCheck
  if (start === undefined) return
  const { dir } = await deps.prepare(item, options.cache, join(options.out, 'work'), deps.exec)
  stageRunFiles(dir, deps.readFile, deps.writeFile)
  const inputs = hash({
    ...caseRevision(item),
    start,
    refute,
    model: options.model,
    settings: plugins.settings,
  })
  const attempts = Array.from({ length: options.attempts }, (_, at) => at + 1)
  await pool(attempts, options.jobs, async (attempt) => {
    const path = rawPath(options, item, attempt)
    const saved = readAttempt(path, deps)
    if (saved !== null && 'check' in saved && saved.inputs === inputs) return
    deps.log(`approval check ${item.id} ${attempt}/${options.attempts}`)
    let result: Attempt
    try {
      const run = { dir, references: options.prompts, model: options.model }
      const check = await runApprovalCheck(
        start,
        { ...run, ...(plugins.settings === undefined ? {} : { settings: plugins.settings }) },
        deps.exec,
      )
      result = { inputs, check }
    } catch (error) {
      result = { error: describeStepFailure(error).message }
    }
    deps.writeFile(path, `${JSON.stringify(result, null, 2)}\n`)
  })
}

/** Judges each finished attempt's added findings against the case's unwanted claims. */
async function gradeCase(
  item: EvalCase,
  options: Options,
  plugins: Plugins,
  deps: BenchDeps,
): Promise<void> {
  const unwanted = item.approvalCheck?.unwanted
  if (unwanted === undefined) return
  const attempts = Array.from({ length: options.attempts }, (_, at) => at + 1)
  await pool(attempts, options.jobs, async (attempt) => {
    const path = rawPath(options, item, attempt)
    const saved = readAttempt(path, deps)
    if (saved === null || 'error' in saved || saved.check.outcome === 'failed') return
    const key = hash({ unwanted, findings: saved.check.findings, judge: options.judge })
    if (saved.graded?.inputs === key) return
    deps.log(`judge ${item.id} ${attempt}/${options.attempts}`)
    try {
      const assignment = await judgeFindings(
        unwanted,
        saved.check.findings,
        options.judge,
        deps.exec,
        plugins.noPlugins,
      )
      const graded = {
        judge: options.judge,
        inputs: key,
        raised: assignment.map((found) => found !== null),
      }
      deps.writeFile(path, `${JSON.stringify({ ...saved, graded }, null, 2)}\n`)
    } catch (error) {
      deps.log(`judge ${item.id} ${attempt} failed: ${describeStepFailure(error).message}`)
    }
  })
}

function summarize(cases: readonly EvalCase[], options: Options, deps: BenchDeps): string {
  const all: Array<Attempt | null> = []
  const tallies = cases.map((item) => {
    const attempts = Array.from({ length: options.attempts }, (_, at) =>
      readAttempt(rawPath(options, item, at + 1), deps),
    )
    all.push(...attempts)
    return tallyCase(item.id, attempts)
  })
  const text = renderApprovalSummary(tallies, options.model, all)
  deps.writeFile(join(options.out, 'summary.json'), `${JSON.stringify({ tallies }, null, 2)}\n`)
  deps.writeFile(join(options.out, 'summary.md'), `${text}\n`)
  return text
}

/**
 * `code-reviewer bench-approval-check`: runs the real approval check, with the `refute.md` in
 * `--prompts`, on a case's review that would Approve, and scores whether it added a finding the
 * case lists as unwanted. A model judge (`--judge`, never the model under test) matches claims.
 */
export async function runApprovalBenchCli(
  args: string[],
  deps: BenchDeps = defaultBenchDeps,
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
    },
  })
  const scoreOnly = values['score-only'] === true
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
  }
  if (options.judge === options.model)
    throw new Error('bench-approval-check: --judge must differ from --model.')
  const ids = new Set(values.case ?? [])
  const cases = parseEvalCases(
    JSON.parse(deps.readFile(values.cases)) as unknown,
    dirname(values.cases),
  ).filter((item) => item.approvalCheck !== undefined && (ids.size === 0 || ids.has(item.id)))
  if (cases.length === 0) throw new Error('bench-approval-check found no approvalCheck cases.')
  if (!scoreOnly) {
    const plugins = await benchPlugins(deps.exec, process.cwd(), true, (line) => deps.log(line))
    const refute = deps.readFile(join(options.prompts, 'refute.md'))
    for (const item of cases) await runCase(item, options, refute, plugins, deps)
    for (const item of cases) await gradeCase(item, options, plugins, deps)
  }
  process.stdout.write(`${summarize(cases, options, deps)}\n`)
  return 0
}
