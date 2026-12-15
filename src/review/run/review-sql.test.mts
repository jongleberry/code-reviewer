import { mkdirSync, writeFileSync, mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ExecError, type Exec } from '../benchmark/exec.mts'
import { createStepWatch, CostCeilingReached } from '../step-watch.mts'
import { DEFAULT_PLAN_VALUES } from '../plan-settings.mts'
import { DEFAULT_STEP_MODELS } from '../models.mts'
import { prepareReview } from '../prepare.mts'
import { fakeIo, OLD } from '../prepare-fake-io.mts'
import { chooseSkills } from './review-select.mts'
let out: string
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), 'select-sql-'))
})
afterEach(() => rmSync(out, { recursive: true, force: true }))
it('leaves small changes light and offers SQL escalation only when enabled', async () => {
  const io = fakeIo({ lines: 5 })
  io.diff.mockResolvedValue(
    'diff --git a/src/a.ts b/src/a.ts\n@@ -0,0 +1 @@\n+db.query("select 1")\n',
  )
  const enabled = await prepareReview(io, { out })
  expect(JSON.parse(readFileSync(join(out, 'plan.json'), 'utf8'))).toMatchObject({
    mode: 'light',
    effort: 'low',
  })
  expect(enabled.plan.mode).toBe('light')
  expect(enabled.sqlReview?.highEffort('high')).toMatchObject({ mode: 'full', effort: 'high' })
  const disabled = await prepareReview(io, {
    out,
    values: { ...DEFAULT_PLAN_VALUES, sqlInCode: false },
  })
  expect(disabled.sqlReview).toBeUndefined()
})

async function setupFollowUp() {
  const io = fakeIo({ reviewed: OLD })
  io.compareDiff.mockResolvedValue('diff --git a/since.ts b/since.ts\n+newer\n')
  const initial = await prepareReview(io, {
    out,
    values: { ...DEFAULT_PLAN_VALUES, generatedPaths: ['src/auto/**'] },
  })
  const result = (structured_output: object) =>
    JSON.stringify({ type: 'result', total_cost_usd: 0.01, structured_output })
  const exec = vi
    .fn<Exec>()
    .mockResolvedValueOnce(result({ skills: [], sqlEffort: 'high' }))
    .mockResolvedValueOnce(result({ skills: ['rules:foo'] }))
  const steps = {
    exec,
    rulePlugins: ['rules'],
    references: out,
    targets: { disabled: 'all' as const },
  }
  const run = {
    out,
    tree: '/tree',
    title: 'SQL',
    skills: [{ name: 'rules:foo', description: 'Foo' }],
    installs: [],
    settings: {},
    models: DEFAULT_STEP_MODELS,
  }
  return { steps, run, initial, exec }
}

it.each([true, false])('keeps the SQL failure when another selection runs: %s', async (again) => {
  const { run, steps, initial, exec } = await setupFollowUp()
  let first = true
  const attempt: Exec = async (...args) => {
    if (!first) return exec(...args)
    first = false
    throw new ExecError('crash', 1, '', null)
  }
  const plan = {
    ...run.models.plan,
    steps: {
      select: [
        { harness: 'claude', model: 'a' },
        { harness: 'claude', model: 'b' },
      ],
    },
  }
  const { skillChoice } = await chooseSkills(
    { ...steps, rulePlugins: again ? steps.rulePlugins : [], exec: attempt },
    { ...run, models: { plan } },
    initial,
  )
  expect(skillChoice.ran).toMatchObject({
    model: again ? 'a' : 'b',
    skipped: [{ model: 'a', failure: 'crash' }],
  })
})

it.each([
  {
    case: 'failed SQL call',
    initialAnswer: null,
    targetAnswer: { targets: ['query'] },
    expected: 'unknown',
    targets: ['query'],
  },
  {
    case: 'missing SQL decision',
    initialAnswer: {},
    targetAnswer: { targets: [] },
    expected: 'unknown',
    targets: [],
  },
  {
    case: 'invalid SQL decision',
    initialAnswer: { sqlEffort: 'low' },
    targetAnswer: { targets: [] },
    expected: 'unknown',
    targets: [],
  },
  {
    case: 'failed target call',
    initialAnswer: { sqlEffort: 'high' },
    targetAnswer: null,
    expected: 'high',
    targets: [],
  },
  {
    case: 'explicit keep',
    initialAnswer: { sqlEffort: 'keep' },
    targetAnswer: null,
    expected: 'keep',
    targets: [],
  },
])(
  'handles $case without rule plugins',
  async ({ initialAnswer, targetAnswer, expected, targets }) => {
    const { run, initial } = await setupFollowUp()
    mkdirSync(join(out, 'targets'))
    writeFileSync(
      join(out, 'targets', 'query.md'),
      '---\nname: query\nwhen: SQL changes\n---\nCheck the query.',
    )
    const exec = vi.fn<Exec>(async (_command, args) => {
      const answer = args[1]?.includes('## SQL in code') ? initialAnswer : targetAnswer
      if (answer === null) throw new Error('Selection failed')
      return JSON.stringify({ type: 'result', structured_output: answer })
    })
    const { prepared, skillChoice } = await chooseSkills(
      { exec, rulePlugins: [], references: out },
      { ...run, skills: [] },
      initial,
    )
    expect(skillChoice.sqlEffort).toBe(expected)
    expect(skillChoice.targets).toEqual(targets)
    const plan = JSON.parse(readFileSync(join(out, 'plan.json'), 'utf8'))
    expect(plan).toEqual(prepared.plan)
    expect(plan).toMatchObject(
      expected === 'keep'
        ? { mode: 'light', effort: 'low' }
        : { mode: 'full', effort: 'high', sinceSha: null },
    )
    if (expected === 'unknown') expect(plan.reasons[0]).toContain('could not determine')
    if (expected === 'high') expect(skillChoice.error).toContain('Selection failed')
    expect(JSON.parse(readFileSync(join(out, 'skills.json'), 'utf8')).sqlEffort).toBe(expected)
  },
)

it('holds the review when the first selection spends the ceiling', async () => {
  const { steps, run, initial, exec } = await setupFollowUp()
  const watch = createStepWatch({ now: Date.now, ceilingUsd: 0.01 })
  await expect(
    chooseSkills(steps, { ...run, models: { ...run.models, watch } }, initial),
  ).rejects.toBeInstanceOf(CostCeilingReached)
  expect(exec).toHaveBeenCalledTimes(1)
})

it('reselects on the full diff and records both calls when SQL raises follow-up effort', async () => {
  const { steps, run, initial, exec } = await setupFollowUp()
  const { prepared, skillChoice } = await chooseSkills(steps, run, initial)
  expect(prepared.plan).toMatchObject({ mode: 'full', effort: 'high', sinceSha: null })
  expect(skillChoice).toMatchObject({
    selected: ['rules:foo'],
    sqlEffort: 'high',
    usage: { costUsd: 0.02 },
  })
  const first = exec.mock.calls[0]![1]
  expect(first[1]).toContain('src/auto/**')
  expect(first[1]).toContain('since.ts')
  expect(first[1]).toContain('ast-rules/sql/sgconfig.yml')
  expect(first.join(' ')).toContain('Bash(ast-grep scan --config')
  expect(exec.mock.calls[1]![1][1]).not.toContain('since.ts')
  expect(JSON.parse(readFileSync(join(out, 'plan.json'), 'utf8'))).toEqual(prepared.plan)
})
