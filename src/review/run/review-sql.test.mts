import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Exec } from '../benchmark/exec.mts'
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
  const enabled = await prepareReview(io, { out })
  expect(enabled.plan.mode).toBe('light')
  expect(enabled.highEffortForSql?.()).toMatchObject({ mode: 'full', effort: 'high' })
  const disabled = await prepareReview(io, {
    out,
    values: { ...DEFAULT_PLAN_VALUES, sqlInCode: false },
  })
  expect(disabled.highEffortForSql).toBeUndefined()
})

it('reselects on the full diff and records both calls when SQL raises follow-up effort', async () => {
  const io = fakeIo({ reviewed: OLD })
  io.compareDiff.mockResolvedValue('diff --git a/since.ts b/since.ts\n+newer\n')
  const initial = await prepareReview(io, { out })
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
  const { prepared, skillChoice } = await chooseSkills(steps, run, initial)
  expect(prepared.plan).toMatchObject({ mode: 'full', effort: 'high', sinceSha: null })
  expect(skillChoice).toMatchObject({
    selected: ['rules:foo'],
    sqlEffort: 'high',
    usage: { costUsd: 0.02 },
  })
  const first = exec.mock.calls[0]![1]
  expect(first[1]).toContain('since.ts')
  expect(first[1]).toContain('ast-rules/sql/sgconfig.yml')
  expect(first.join(' ')).toContain('Bash(ast-grep scan --config')
  expect(exec.mock.calls[1]![1][1]).not.toContain('since.ts')
  expect(JSON.parse(readFileSync(join(out, 'plan.json'), 'utf8'))).toEqual(prepared.plan)
})
