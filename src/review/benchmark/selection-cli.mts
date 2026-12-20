import { inRun } from './exec.mts'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'

import {
  DEFAULT_RULE_PLUGINS,
  parsePluginInstalls,
  parsePluginList,
  pluginSettings,
} from '../plugins.mts'
import { resolveModelPlan, type StepModels } from '../models.mts'
import { pool } from '../run/pool.mts'
import { listRuleSkills, selectSkills } from '../run/select-skills.mts'
import { rulesOverride, type RulesOverride } from './rules-dir.mts'
import { benchTargets } from './bench-targets.mts'
import { assertCaseSkills } from './case-skills.mts'
import { parseEvalCases, type EvalCase } from './cases.mts'
import { defaultBenchDeps, type BenchDeps } from './cli.mts'
import { selectionText, type SelectionText } from './selection-input.mts'
import { readRecord, recordStepRows } from './results-write.mts'
import { rawPath, scoreAll } from './selection-summary.mts'

/** The selection bench snapshots cases as `bench` does and calls the real selection step. */
export type SelectionBenchDeps = BenchDeps & {
  skills: typeof listRuleSkills
  /** The checks a case may name and the select step is offered: built in, then from plugins. */
  targets: typeof benchTargets
  select: typeof selectSkills
}

export const defaultSelectionDeps: SelectionBenchDeps = {
  ...defaultBenchDeps,
  skills: listRuleSkills,
  targets: benchTargets,
  select: selectSkills,
}

const isSelectable = (item: EvalCase): boolean =>
  item.expectedSkills !== undefined ||
  item.expectedTargets !== undefined ||
  item.unwantedTargets !== undefined

type Options = {
  out: string
  cache: string
  attempts: number
  jobs: number
  model: string
  models: StepModels
  rules?: RulesOverride
}

function positive(value: string, name: string): number {
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`--${name} must be a positive integer.`)
  return count
}

async function runAll(
  cases: EvalCase[],
  options: Options,
  deps: SelectionBenchDeps,
  offered: ReadonlyArray<{ name: string; when: string }>,
): Promise<void> {
  // One listing gives both the rule skills offered and the isolation settings, as in `review`.
  const listed = await deps.exec('claude', ['plugin', 'list', '--json'])
  // An override run turns the installed rule plugins off and offers the override's skills instead.
  const settings = pluginSettings(
    parsePluginList(listed, process.cwd()),
    DEFAULT_RULE_PLUGINS,
    options.rules === undefined,
  )
  const skills = deps.skills(
    options.rules?.installs ?? parsePluginInstalls(listed),
    DEFAULT_RULE_PLUGINS,
  )
  assertCaseSkills(
    cases,
    skills.map((skill) => skill.name),
  )
  const targets = offered.map(({ name, when }) => ({ name, when }))
  const tasks: Array<{ item: EvalCase; attempt: number; dir: string; text: SelectionText }> = []
  for (const item of cases) {
    deps.log(`snapshot ${item.id}`)
    const snapshot = await deps.prepare(item, options.cache, join(options.out, 'work'), deps.exec)
    const text = selectionText(snapshot, (path) => deps.readFile(path))
    for (let attempt = 1; attempt <= options.attempts; attempt += 1)
      tasks.push({ item, attempt, dir: snapshot.dir, text })
  }
  await pool(tasks, options.jobs, async ({ item, attempt, dir, text }) => {
    deps.log(`select ${item.id} ${attempt}`)
    const choice = await deps.select({
      ...text,
      skills,
      ...(targets.length === 0 ? {} : { targets }),
      settings,
      models: options.models,
      exec: inRun(deps.exec, options.out),
      cwd: dir,
    })
    // The saved attempt records its model, so `--record` knows what it measured, and the target
    // names it was offered, so `--score-only` never grades it against renamed targets.
    const saved = {
      ...choice,
      model: options.model,
      offeredTargets: targets.map((t) => t.name),
      ...(options.rules === undefined ? {} : { rulesDir: options.rules.dir }),
    }
    deps.writeFile(rawPath(options.out, item.id, attempt), `${JSON.stringify(saved, null, 2)}\n`)
  })
}

/**
 * `code-reviewer bench-selection`: run the Haiku skill-selection step `--attempts` times on each
 * case that declares `expectedSkills` or target expectations, and score the results.
 */
export async function runReviewSelectionBenchCli(
  args: string[],
  deps: SelectionBenchDeps = defaultSelectionDeps,
): Promise<number> {
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      cases: { type: 'string', multiple: true },
      out: { type: 'string' },
      cache: { type: 'string' },
      case: { type: 'string', multiple: true },
      attempts: { type: 'string' },
      jobs: { type: 'string' },
      model: { type: 'string' },
      'score-only': { type: 'boolean' },
      'rules-dir': { type: 'string' },
      record: { type: 'string' },
    },
  })
  const files = values.cases ?? []
  if (files.length === 0 || values.out === undefined)
    throw new Error('bench-selection needs --cases and --out.')
  const rules = rulesOverride('bench-selection', values)
  // A malformed record stops the command before any model call.
  if (values.record !== undefined) readRecord(values.record, deps)
  const ids = new Set(values.case ?? [])
  const known = await deps.targets(deps, undefined, rules)
  const cases = files
    .flatMap((file) =>
      parseEvalCases(JSON.parse(deps.readFile(file)) as unknown, dirname(file), known, ids),
    )
    .filter((item) => isSelectable(item) && (ids.size === 0 || ids.has(item.id)))
  if (new Set(cases.map((item) => item.id)).size !== cases.length)
    throw new Error('bench-selection case ids must be unique across --cases files.')
  if (cases.length === 0)
    throw new Error('bench-selection found no cases with expectedSkills or target expectations.')
  const model = values.model ?? 'sonnet'
  const select = [{ harness: 'claude' as const, model }]
  const options: Options = {
    out: values.out,
    cache: values.cache ?? join(values.out, 'cache'),
    attempts: positive(values.attempts ?? '3', 'attempts'),
    jobs: positive(values.jobs ?? '3', 'jobs'),
    model,
    models: { plan: resolveModelPlan(undefined, { select }) },
    ...(rules === undefined ? {} : { rules }),
  }
  if (values['score-only'] !== true) await runAll(cases, options, deps, known)
  const { line, rows } = scoreAll(cases, options, deps)
  process.stdout.write(`${line}\n`)
  if (values.record !== undefined)
    await recordStepRows(values.record, rows, 'model', options.out, deps)
  return 0
}
