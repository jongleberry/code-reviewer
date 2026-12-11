import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { GUARD_MAX_TURNS, GUARD_PILLAR, guardApplies } from '../guard.mts'
import { failedSkips } from './failed-skips.mts'
import { resolveModelPlan } from '../models.mts'
import type { Pillar } from '../pillar-name.mts'
import { runGuard } from './guard-run.mts'
import { pillarCapabilities } from './pillar-capabilities.mts'
import type { PillarsInput } from './pillars.mts'
import { runPillarsAndFocus } from './review-focus.mts'
import { SHIPPED_RUN_TEXT } from './shipped-run-text.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const answer = (structured: unknown) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.1,
    num_turns: 3,
    structured_output: structured,
  })

const FINDING = {
  severity: 'low',
  title: 'Nothing stops a step running the install without a token from recurring',
  body: 'This change repairs what the earlier change broke.',
  prevent: 'A policy check under ci/ modelled on token-policy.mts.',
  path: 'a.yml',
  line: 3,
}

function setup(overrides: Partial<PillarsInput> = {}) {
  const out = mkdtempSync(join(tmpdir(), 'guard-run-'))
  dirs.push(out)
  const input: PillarsInput = {
    pillars: [{ pillar: 'design', model: 'sonnet' }],
    tree: '/tree',
    run: { out, sinceSha: null, hasRules: false },
    mode: 'full',
    jobs: 1,
    contract: 'CONTRACT',
    runText: SHIPPED_RUN_TEXT,
    readPillar: (pillar: Pillar) => `PILLAR TEXT ${pillar}`,
    skills: ['p:s'],
    exec: vi.fn(),
    ...overrides,
  }
  return input
}

const flag = (call: unknown, name: string) => {
  const args = (call as [string, string[]])[1]
  return args[args.indexOf(name) + 1]
}

describe('guardApplies', () => {
  it('runs on a full review that plans the design pillar only', () => {
    const design = [{ pillar: 'design' as const }]
    expect(guardApplies('full', design)).toBe(true)
    expect(guardApplies('light', design)).toBe(false)
    expect(guardApplies('full', [{ pillar: 'rules' as const }])).toBe(false)
  })
})

describe('guard step capabilities', () => {
  it('reads and searches the tree and never loads a rule skill', () => {
    expect(pillarCapabilities(GUARD_PILLAR)).toMatchObject({ files: true, skills: false })
    expect(pillarCapabilities(GUARD_PILLAR, true).skills).toBe(false)
    expect(pillarCapabilities('design', true).skills).toBe(true)
  })
})

describe('runGuard', () => {
  it('asks once with the contract as the system prompt, the pillar file, a turn cap and no skills, and keeps one finding', async () => {
    const exec = vi.fn(async () => answer({ findings: [FINDING, { ...FINDING, title: 'Second' }] }))
    const input = setup({ exec, settings: { enabledPlugins: {} } })
    const result = await runGuard(input)
    expect(exec).toHaveBeenCalledOnce()
    expect(result.pillar).toBe('guard')
    expect(result.error).toBeUndefined()
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]).toMatchObject({ pillar: 'guard', severity: 'low', path: 'a.yml' })
    const call = exec.mock.calls[0]
    expect(flag(call, '--append-system-prompt')).toBe('CONTRACT')
    expect(flag(call, '-p')).toContain('PILLAR TEXT guard')
    expect(flag(call, '-p')).not.toContain('CONTRACT')
    expect(flag(call, '--max-turns')).toBe(String(GUARD_MAX_TURNS))
    expect(flag(call, '--tools')).not.toContain('Skill')
    expect((call as unknown as [string, string[]])[1]).toContain('--settings')
  })

  it('returns no finding when the model finds nothing to recommend', async () => {
    const result = await runGuard(setup({ exec: vi.fn(async () => answer({ findings: [] })) }))
    expect(result.findings).toEqual([])
    expect(result.error).toBeUndefined()
  })

  it('uses the guard model, then the pillars model, when one is set', async () => {
    const exec = vi.fn(async () => answer({ findings: [] }))
    const own = resolveModelPlan(undefined, {
      'pillar.guard': [{ harness: 'claude', model: 'haiku' }],
    })
    await runGuard(setup({ exec, models: { plan: own } }))
    expect(flag(exec.mock.calls[0], '--model')).toBe('haiku')
  })

  it('does not retry: a run that fails once is a failed result with its cost', async () => {
    const exec = vi.fn(async () => 'not json')
    const result = await runGuard(setup({ exec }))
    expect(exec).toHaveBeenCalledOnce()
    expect(result.findings).toEqual([])
    expect(result.error).toBeDefined()
    expect(result.failedAttempts).toHaveLength(1)
  })

  it('records a failure that came before any model was chosen', async () => {
    const broken = resolveModelPlan(undefined, { pillars: 'nowhere' as never })
    const result = await runGuard(setup({ models: { plan: broken } }))
    expect(result.error).toBeDefined()
    expect(result.model).toBe('sonnet')
    expect(result.ran).toBeUndefined()
    expect(result.usage).toBeNull()
  })

  it('records which model answered when the answer fails validation', async () => {
    const result = await runGuard(setup({ exec: vi.fn(async () => answer({ nothing: true })) }))
    expect(result.error).toContain('no structured findings')
    expect(result.model).toBe('sonnet')
    expect(result.ran).toBeDefined()
  })

  it('records the cost of a run whose answer fails validation', async () => {
    const result = await runGuard(setup({ exec: vi.fn(async () => answer({ nothing: true })) }))
    expect(result.failedAttempts).toHaveLength(1)
    expect(result.failedAttempts[0]?.usage?.costUsd).toBeCloseTo(0.1)
  })

  it('is never listed as a skipped pillar, so a failure cannot turn an approval into a comment', async () => {
    const failed = await runGuard(setup({ exec: vi.fn(async () => 'not json') }))
    expect(failedSkips([failed])).toEqual([])
  })
})

describe('runPillarsAndFocus with the guard step', () => {
  const pillarAnswer = answer({ findings: [] })

  it('runs the guard step beside the pillars on a full review and names it for the verifier', async () => {
    const exec = vi.fn(async (...call: unknown[]) =>
      JSON.stringify(call).includes('PILLAR TEXT guard')
        ? answer({ findings: [FINDING] })
        : pillarAnswer,
    )
    const run = await runPillarsAndFocus(setup({ exec: exec as never }), undefined)
    expect(run.results.map((entry) => entry.pillar)).toEqual(['design'])
    expect(run.judged.map((entry) => entry.pillar)).toEqual(['design', 'guard'])
    expect(run.extraPillars).toEqual(['guard'])
    expect(run.judged[1]?.findings).toHaveLength(1)
  })

  it('does not run on a light review, or a plan without the design pillar', async () => {
    const exec = vi.fn(async () => pillarAnswer)
    const light = await runPillarsAndFocus(setup({ exec, mode: 'light' }), undefined)
    expect(light.judged.map((entry) => entry.pillar)).toEqual(['design'])
    expect(light.extraPillars).toEqual([])
    const noDesign = await runPillarsAndFocus(
      setup({ exec, pillars: [{ pillar: 'rules', model: 'sonnet' }] }),
      undefined,
    )
    expect(noDesign.judged.map((entry) => entry.pillar)).toEqual(['rules'])
  })

  it('keeps the guard step before the focus step in the judged results', async () => {
    const exec = vi.fn(async (...call: unknown[]) =>
      JSON.stringify(call).includes('Requested checks')
        ? answer({ points: [], findings: [] })
        : pillarAnswer,
    )
    const run = await runPillarsAndFocus(setup({ exec: exec as never }), ['is it bounded'])
    expect(run.judged.map((entry) => entry.pillar)).toEqual(['design', 'guard', 'focus'])
    expect(run.extraPillars).toEqual(['guard', 'focus'])
  })
})
