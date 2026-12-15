import { inRun } from './exec.mts'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import { describeStepFailure } from '../../harness/runner.mts'
import { resolveModelPlan, type StepModels } from '../models.mts'
import { filterLearnings } from '../run/learnings-read.mts'
import { defaultReferencesDir } from '../targets.mts'
import { defaultBenchDeps, type BenchDeps } from './cli.mts'
import { parseLearningsCases, type LearningsCase } from './learnings-cases.mts'
import type { Usage } from './usage.mts'

export type LearningsScore = {
  id: string
  caseId: string
  kept: string[]
  missed: string[]
  wrongly: string[]
  pass: boolean
  costUsd: number | null
  error?: string
}

/** Deterministic grade: every expected id kept, no excluded one. */
export function scoreLearnings(
  item: LearningsCase,
  kept: readonly string[] | undefined,
  costUsd: number | null,
  error?: string,
): LearningsScore {
  const got = kept ?? []
  const missed = item.expected.filter((name) => !got.includes(name))
  const wrongly = item.excluded.filter((name) => got.includes(name))
  return {
    id: item.id,
    caseId: item.id,
    kept: [...got],
    missed,
    wrongly,
    pass: kept !== undefined && missed.length === 0 && wrongly.length === 0,
    costUsd,
    ...(error === undefined ? {} : { error }),
  }
}

export function renderLearnings(scores: readonly LearningsScore[]): string {
  const list = (names: readonly string[]) => (names.length === 0 ? '-' : names.join(', '))
  const rows = scores.map(
    (score) =>
      `| ${score.id} | ${list(score.kept)} | ${list(score.missed)} | ${list(score.wrongly)} | ${score.pass ? 'pass' : score.error === undefined ? 'FAIL' : `error: ${score.error}`} | ${score.costUsd === null ? 'n/a' : `$${score.costUsd.toFixed(4)}`} |`,
  )
  const passed = scores.filter((score) => score.pass).length
  return [
    `Passed ${passed} of ${scores.length}.`,
    '',
    '| Case | Kept | Missed | Kept but excluded | Result | Cost |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n')
}

const costOf = (usage: Usage | null) => usage?.costUsd ?? null

const positive = (value: string): number => {
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1)
    throw new Error('--attempts must be a positive integer.')
  return count
}

/**
 * `code-reviewer bench-learnings`: runs the live learnings step's model call on each case's offered
 * learnings (no service, no checkout, no tools) and grades the ids it keeps by code.
 */
export async function runLearningsBenchCli(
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
    },
  })
  if (values.cases === undefined || values.out === undefined)
    throw new Error('bench-learnings needs --cases and --out.')
  const ids = new Set(values.case ?? [])
  const cases = parseLearningsCases(JSON.parse(deps.readFile(values.cases)) as unknown).filter(
    (item) => ids.size === 0 || ids.has(item.id),
  )
  if (cases.length === 0) throw new Error('bench-learnings found no cases.')
  const attempts = positive(values.attempts ?? '1')
  const instructions = deps.readFile(join(values.prompts ?? defaultReferencesDir(), 'learnings.md'))
  // The live step's tier unless `--model` names one.
  const models: StepModels | undefined =
    values.model === undefined
      ? undefined
      : {
          plan: resolveModelPlan(undefined, {
            learnings: [{ harness: 'claude', model: values.model }],
          }),
        }
  const run = { exec: inRun(deps.exec, values.out), cwd: process.cwd() }
  const scores: LearningsScore[] = []
  for (const item of cases) {
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      deps.log(`learnings ${item.id} ${attempt}/${attempts}`)
      const { title, paths, offered } = item
      const score = await filterLearnings({
        instructions,
        title,
        paths,
        offered,
        models,
        ...run,
      }).then(
        (done) =>
          scoreLearnings(
            item,
            done.applies.map((entry) => entry.id),
            costOf(done.usage),
          ),
        (error: unknown) => {
          const { message, usage } = describeStepFailure(error)
          return scoreLearnings(item, undefined, costOf(usage), message)
        },
      )
      scores.push({ ...score, id: attempts === 1 ? item.id : `${item.id}#${attempt}` })
    }
  }
  const summaryPath = join(values.out, 'summary.md')
  const saved = { model: values.model ?? 'step default (small tier)', scores }
  deps.writeFile(join(values.out, 'summary.json'), `${JSON.stringify(saved, null, 2)}\n`)
  deps.writeFile(summaryPath, `${renderLearnings(scores)}\n`)
  const passed = scores.filter((score) => score.pass).length
  const cost = scores.reduce((sum, score) => sum + (score.costUsd ?? 0), 0)
  process.stdout.write(
    `${JSON.stringify({ summary: summaryPath, attempts: scores.length, passed, costUsd: cost })}\n`,
  )
  return 0
}
