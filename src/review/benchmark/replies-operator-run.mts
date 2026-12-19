import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describeStepFailure } from '../../harness/runner.mts'
import { NO_TOOLS } from '../../harness/types.mts'
import { pluginRoot } from '../../plugin-root.mts'
import { resolveModelPlan, runModelStep, type StepModels } from '../models.mts'
import type { BenchDeps } from './cli.mts'
import { inRun } from './exec.mts'
import {
  buildOperatorPrompt,
  parseOperatorCases,
  positive,
  renderOperator,
  SAY_SCHEMA,
  scoreOperator,
  shortError,
  stepTwo,
  type OperatorCase,
  type OperatorScore,
} from './replies-operator.mts'
import { recordRepliesRun, repliesSaved } from './results-replies.mts'
import { RECORDED_MODEL, readRecord } from './results-write.mts'
import { knownCost } from './usage.mts'

/** Runs each case's wait result through Step 2 of the skill on the `replies` step's model, no tools. */
export async function runOperatorBench(
  cases: readonly OperatorCase[],
  options: { out: string; model: string | undefined; attempts: number; skill?: string },
  deps: BenchDeps,
): Promise<OperatorScore[]> {
  const skill = options.skill ?? join(pluginRoot(), 'skills/review-loop/SKILL.md')
  const step = stepTwo(readFileSync(skill, 'utf8'))
  const models: StepModels = {
    plan: resolveModelPlan(
      undefined,
      options.model === undefined ? {} : { replies: [{ harness: 'claude', model: options.model }] },
    ),
  }
  const scores: OperatorScore[] = []
  for (const item of cases) {
    for (let attempt = 1; attempt <= options.attempts; attempt += 1) {
      deps.log(`operator ${item.id} ${attempt}/${options.attempts}`)
      let said: string | undefined
      let usage = null
      let error: string | undefined
      try {
        const run = await runModelStep(
          models,
          { keys: ['replies'], fallback: 'medium' },
          {
            prompt: buildOperatorPrompt(step, item.waitResult),
            label: 'Operator run',
            maxTurns: 3,
            schema: SAY_SCHEMA,
            can: NO_TOOLS,
            cwd: process.cwd(),
            effort: 'low',
          },
          inRun(deps.exec, options.out),
        )
        usage = run.usage
        const answer = run.structured as { say?: unknown } | null
        if (typeof answer?.say === 'string') said = answer.say
        else error = 'the model returned no `say` string'
      } catch (caught) {
        const failure = describeStepFailure(caught)
        usage = failure.usage
        error = shortError(failure.message)
      }
      const id = options.attempts === 1 ? item.id : `${item.id}#${attempt}`
      if (error !== undefined) deps.log(`operator ${id} errored: ${error}`)
      scores.push({
        ...scoreOperator(item, said, knownCost(usage)),
        id,
        ...(error === undefined ? {} : { error }),
      })
    }
  }
  return scores
}

/** What `bench-replies --operator` was given: the same flags as the reply-only mode. */
export type OperatorArgs = {
  cases: string
  out: string
  case?: string[] | undefined
  model?: string | undefined
  attempts?: string | undefined
  record?: string | undefined
  prompts?: string | undefined
}

/** `bench-replies --operator`: grades what the loop tells the operator for each simulated wait result. */
export async function runOperatorCli(args: OperatorArgs, deps: BenchDeps): Promise<number> {
  if (args.prompts !== undefined)
    throw new Error('bench-replies --prompts does not apply to --operator.')
  // A malformed record stops the command before any model call.
  if (args.record !== undefined) readRecord(args.record, deps)
  const ids = new Set(args.case ?? [])
  const cases = parseOperatorCases(JSON.parse(deps.readFile(args.cases)) as unknown).filter(
    (item) => ids.size === 0 || ids.has(item.id),
  )
  if (cases.length === 0) throw new Error('bench-replies --operator found no cases.')
  const attempts = positive(args.attempts ?? '1', 'attempts')
  const scores = await runOperatorBench(cases, { out: args.out, model: args.model, attempts }, deps)
  const summaryPath = join(args.out, 'summary.md')
  const saved = await repliesSaved(args.model ?? RECORDED_MODEL, scores, deps)
  deps.writeFile(join(args.out, 'summary.json'), `${JSON.stringify(saved, null, 2)}\n`)
  deps.writeFile(summaryPath, `${renderOperator(scores)}\n`)
  const passed = scores.filter((score) => score.pass).length
  const costUsd = scores.reduce((sum, score) => sum + (score.costUsd ?? 0), 0)
  process.stdout.write(
    `${JSON.stringify({ summary: summaryPath, attempts: scores.length, passed, costUsd })}\n`,
  )
  if (args.record !== undefined) await recordRepliesRun(args.record, saved, args.out, deps)
  return 0
}
