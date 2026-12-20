import { inRun } from './exec.mts'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'

import type { FocusPoint } from '../focus.mts'
import { resolveModelPlan, type StepModels } from '../models.mts'
import { runFocus } from '../run/focus-run.mts'
import { pool } from '../run/pool.mts'
import { defaultReferencesDir } from '../targets.mts'
import { benchTargets } from './bench-targets.mts'
import { isFixtureCase, parseEvalCases } from './cases.mts'
import { defaultBenchDeps, type BenchDeps } from './cli.mts'
import { prepareFocusCase } from './focus-prepare.mts'
import type { FocusRawResult } from './focus-score.mts'
import { rawPath, scoreAll, type FocusCase } from './focus-summary.mts'
import { assertInstalledCaseSkills } from './case-skills.mts'
import { rulesOverride, type RulesOverride } from './rules-dir.mts'
import { benchPlugins } from './plugin-settings.mts'
import { stageCaseRules } from './rules.mts'
import { readRecord, RECORDED_MODEL } from './results-write.mts'
import { recordFocusRun } from './results-focus.mts'
import { parseRunText, RUN_TEXT_FILE } from '../run/run-text.mts'

export type FocusBenchDeps = BenchDeps & {
  prepareFocus: typeof prepareFocusCase
  stageRules: typeof stageCaseRules
  runFocus: typeof runFocus
}
export const defaultFocusDeps: FocusBenchDeps = {
  ...defaultBenchDeps,
  prepareFocus: prepareFocusCase,
  stageRules: stageCaseRules,
  runFocus,
}

type Options = {
  out: string
  cache: string
  prompts: string
  mode: 'light' | 'full'
  model: string | undefined
  jobs: number
  noRules: boolean
  rules?: RulesOverride
}

function positive(value: string, name: string): number {
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`--${name} must be a positive integer.`)
  return count
}

function parseMode(value: string | undefined): 'light' | 'full' {
  if (value === undefined || value === 'full') return 'full'
  if (value === 'light') return 'light'
  throw new Error('--mode must be light or full.')
}

const modelsFor = (model: string | undefined): StepModels | undefined =>
  model === undefined
    ? undefined
    : { plan: resolveModelPlan(undefined, { focus: [{ harness: 'claude', model }] }) }

async function runAll(
  cases: readonly FocusCase[],
  options: Options,
  deps: FocusBenchDeps,
): Promise<void> {
  const { settings, installs, pluginDirs } = await benchPlugins(
    deps.exec,
    process.cwd(),
    !options.noRules,
    (line) => deps.log(line),
    options.rules,
  )
  assertInstalledCaseSkills(cases, options.noRules ? undefined : installs)
  const contract = deps.readFile(join(options.prompts, 'pillars', '_contract.md'))
  const runTextPath = join(options.prompts, 'pillars', RUN_TEXT_FILE)
  const runText = parseRunText(deps.readFile(runTextPath), runTextPath)
  const models = modelsFor(options.model)
  // The step runs on Sonnet unless `--model` names another; the saved result records which.
  const identity = {
    model: options.model ?? RECORDED_MODEL,
    noRules: options.noRules,
    mode: options.mode,
    ...(options.rules === undefined ? {} : { rulesDir: options.rules.dir }),
  }
  await pool(cases, options.jobs, async (item) => {
    deps.log(`focus ${item.id}`)
    let raw: FocusRawResult
    try {
      const prepared = await deps.prepareFocus(
        item,
        { cache: options.cache, work: join(options.out, 'work'), noRules: options.noRules },
        { exec: deps.exec, prepare: deps.prepare, stageRules: deps.stageRules },
      )
      const points: FocusPoint[] = item.focus.map((entry) => ({
        point: entry.point,
        origin: entry.target === undefined ? 'requester' : `target:${entry.target}`,
        ...(entry.source === undefined ? {} : { source: entry.source }),
      }))
      const done = await deps.runFocus({
        points,
        tree: prepared.tree,
        run: { out: prepared.out, sinceSha: null, hasRules: prepared.hasRules },
        baseSha: prepared.baseSha,
        headSha: prepared.headSha,
        ...(isFixtureCase(item) ? {} : { pr: item.pr }),
        ...(item.focusRefs === undefined ? {} : { refs: item.focusRefs }),
        mode: options.mode,
        contract,
        runText,
        ...(settings === undefined ? {} : { settings }),
        ...(pluginDirs === undefined ? {} : { pluginDirs }),
        ...(models === undefined ? {} : { models }),
        exec: inRun(deps.exec, options.out),
      })
      raw = {
        id: item.id,
        ...identity,
        answers: done.answers,
        findings: done.result.findings,
        usage: done.result.usage,
        ...(done.result.error === undefined ? {} : { error: done.result.error }),
      }
    } catch (error) {
      raw = {
        id: item.id,
        ...identity,
        answers: [],
        findings: [],
        usage: null,
        error: error instanceof Error ? error.message : String(error),
      }
    }
    deps.writeFile(rawPath(options.out, item.id), `${JSON.stringify(raw, null, 2)}\n`)
  })
}

/**
 * `code-reviewer bench-focus`: runs the real focus step (`runFocus` with computed change facts) on
 * every case declaring `focus`, and grades each point deterministically against `expectedStatus`.
 */
export async function runReviewFocusBenchCli(
  args: string[],
  deps: FocusBenchDeps = defaultFocusDeps,
): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      cases: { type: 'string', multiple: true },
      out: { type: 'string' },
      case: { type: 'string', multiple: true },
      prompts: { type: 'string' },
      model: { type: 'string' },
      mode: { type: 'string' },
      jobs: { type: 'string' },
      cache: { type: 'string' },
      'no-rules': { type: 'boolean' },
      'score-only': { type: 'boolean' },
      'rules-dir': { type: 'string' },
      record: { type: 'string' },
    },
  })
  const files = values.cases ?? []
  if (files.length === 0 || values.out === undefined)
    throw new Error('bench-focus needs --cases and --out.')
  const rules = rulesOverride('bench-focus', values)
  // A malformed record stops the command before any model call.
  if (values.record !== undefined) readRecord(values.record, deps)
  const prompts = values.prompts ?? defaultReferencesDir()
  const targets = await benchTargets(deps, prompts, rules)
  const ids = new Set(values.case ?? [])
  const cases = files
    .flatMap((file) =>
      parseEvalCases(JSON.parse(deps.readFile(file)) as unknown, dirname(file), targets, ids),
    )
    .filter((item): item is FocusCase => item.focus !== undefined)
    .filter((item) => ids.size === 0 || ids.has(item.id))
  if (new Set(cases.map((item) => item.id)).size !== cases.length) {
    throw new Error('bench-focus case ids must be unique across --cases files.')
  }
  if (cases.length === 0) throw new Error('bench-focus found no cases with focus.')
  const options: Options = {
    out: values.out,
    cache: values.cache ?? join(values.out, 'cache'),
    prompts,
    mode: parseMode(values.mode),
    model: values.model,
    jobs: positive(values.jobs ?? '3', 'jobs'),
    noRules: values['no-rules'] === true,
    ...(rules === undefined ? {} : { rules }),
  }
  if (values['score-only'] !== true) await runAll(cases, options, deps)
  const { line, measured } = scoreAll(cases, options.out, deps)
  process.stdout.write(`${line}\n`)
  if (values.record !== undefined)
    await recordFocusRun(values.record, measured, cases.length, options.out, deps)
  return 0
}
