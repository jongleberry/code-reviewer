import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ExecError, type Exec } from '../benchmark/exec.mts'
import type { Pillar } from '../pillar-name.mts'
import { resolveModelPlan } from '../models.mts'
import { runFocus } from './focus-run.mts'
import { reportIncomplete } from './incomplete.mts'
import { runPillarsAndFocus } from './review-focus.mts'
import type { PillarsInput } from './pillars.mts'
import { SHIPPED_RUN_TEXT } from './shipped-run-text.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const answer = (structured: unknown) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.5,
    num_turns: 2,
    structured_output: structured,
  })
const POINTS = [{ point: 'the loop is bounded', origin: 'requester' as const }]
const HOLDS = {
  points: [{ index: 0, status: 'holds', basis: 'Yes.', path: 'a.ts', line: 2 }],
  findings: [],
}

function setup(overrides: Partial<PillarsInput> = {}) {
  const out = mkdtempSync(join(tmpdir(), 'focus-run-'))
  dirs.push(out)
  const input: PillarsInput = {
    pillars: [{ pillar: 'rules', model: 'sonnet' }],
    tree: '/tree',
    run: { out, sinceSha: null, hasRules: false },
    mode: 'full',
    jobs: 1,
    contract: 'CONTRACT',
    runText: SHIPPED_RUN_TEXT,
    readPillar: (pillar: Pillar) => `PILLAR ${pillar}`,
    skills: [],
    exec: vi.fn(),
    ...overrides,
  }
  return input
}

const flag = (call: unknown, name: string) => {
  const args = (call as [string, string[]])[1]
  return args[args.indexOf(name) + 1]
}

describe('runFocus', () => {
  it('points Grok focus at the staged rule skill index', async () => {
    const plan = resolveModelPlan(undefined, { focus: [{ harness: 'grok', model: 'grok-x' }] })
    const exec = vi.fn(async (_command: string, _args: string[]) =>
      JSON.stringify({ structuredOutput: HOLDS }),
    )
    const input = setup({ exec, models: { plan } })
    const dir = join(input.run.out, 'rule-skills')
    mkdirSync(dir)
    const index = join(dir, 'INDEX.md')
    writeFileSync(index, '- team:locks: team/locks/SKILL.md')
    const { answers } = await runFocus({ ...input, points: POINTS })
    expect(answers[0]?.status).toBe('holds')
    expect(exec.mock.calls[0]?.[1][1]).toContain(index)
  })

  it('keeps the friction its answer carries, so a too-large report reaches the step result', async () => {
    const exec = vi.fn(async () =>
      answer({ ...HOLDS, friction: [{ kind: 'too-large', what: 'The diff output was cut.' }] }),
    )
    const { result } = await runFocus({ ...setup({ exec }), points: POINTS })
    expect(result.friction).toEqual([{ kind: 'too-large', what: 'The diff output was cut.' }])
    expect(reportIncomplete([result]).incomplete?.reasons).toEqual([
      { pillar: 'focus', kind: 'too-large', detail: 'The diff output was cut.' },
    ])
  })

  it('collects the friction of every split call, and none when no call reported any', async () => {
    const exec = vi.fn<Exec>(async (...call) =>
      answer(
        JSON.stringify(call).includes('TARGET ONE')
          ? { ...HOLDS, friction: [{ kind: 'too-large', what: 'cut one' }] }
          : { ...HOLDS, friction: [{ kind: 'too-large', what: 'cut two' }] },
      ),
    )
    const points = [
      { point: 'TARGET ONE', origin: 'target:one' as const },
      { point: 'TARGET TWO', origin: 'target:two' as const },
    ]
    const { result } = await runFocus({ ...setup({ exec }), points })
    expect(result.friction?.map((entry) => entry.what)).toEqual(['cut one', 'cut two'])
    const clean = await runFocus({
      ...setup({ exec: vi.fn(async () => answer(HOLDS)) }),
      points,
    })
    expect(clean.result).not.toHaveProperty('friction')
  })

  it('is incomplete when any split call says it did not finish', async () => {
    const exec = vi.fn<Exec>(async (...call) =>
      answer(
        JSON.stringify(call).includes('TARGET ONE')
          ? { ...HOLDS, complete: false, incompleteReason: 'reads failed' }
          : HOLDS,
      ),
    )
    const { result } = await runFocus({
      ...setup({ exec }),
      points: [
        { point: 'TARGET ONE', origin: 'target:one' },
        { point: 'TARGET TWO', origin: 'target:two' },
      ],
    })
    expect(result.unfinished).toEqual(['reads failed'])
    expect(reportIncomplete([result]).incomplete?.reasons).toMatchObject([
      { pillar: 'focus', kind: 'unfinished', detail: 'reads failed' },
    ])
  })

  it('keeps a timeout of one split call behind a call that answered', async () => {
    const exec = vi.fn<Exec>(async (...call) => {
      if (JSON.stringify(call).includes('TARGET ONE')) {
        throw new ExecError('claude timed out', null, '', { killed: true })
      }
      return answer(HOLDS)
    })
    const { result } = await runFocus({
      ...setup({ exec }),
      points: [
        { point: 'TARGET ONE', origin: 'target:one' },
        { point: 'TARGET TWO', origin: 'target:two' },
      ],
    })
    expect(result.error).toBeUndefined()
    expect(result.timedOut).toHaveLength(1)
    expect(reportIncomplete([result]).incomplete?.reasons).toMatchObject([
      { pillar: 'focus', kind: 'timeout' },
    ])
  })

  it('runs one step for all points with the read-only tools of a pillar and the settings', async () => {
    const exec = vi.fn(async () => answer(HOLDS))
    const input = setup({ exec, settings: { enabledPlugins: {} }, mode: 'light' })
    const { result, answers, calls } = await runFocus({ ...input, points: POINTS })
    expect(exec).toHaveBeenCalledOnce()
    expect(calls).toEqual([{ answers: [0], findings: [] }])
    expect(result).toMatchObject({ pillar: 'focus', model: 'sonnet', findings: [] })
    expect(answers).toEqual([
      {
        point: POINTS[0]!.point,
        origin: 'requester',
        status: 'holds',
        basis: 'Yes.',
        path: 'a.ts',
        line: 2,
      },
    ])
    const call = exec.mock.calls[0]
    expect(flag(call, '--tools')).toBe('Read,Grep,Glob,Agent,Skill')
    expect(flag(call, '--add-dir')).toBe(input.run.out)
    expect((call as unknown as [string, string[]])[1]).toContain('--settings')
  })

  it('hands the step the plugin directories of a --rules-dir run', async () => {
    const exec = vi.fn(async () => answer(HOLDS))
    await runFocus({ ...setup({ exec }), pluginDirs: ['/rules/a'], points: POINTS })
    expect(flag(exec.mock.calls[0], '--plugin-dir')).toBe('/rules/a')
  })

  it('runs on the focus model when one is set, then the pillars model', async () => {
    const exec = vi.fn(async () => answer(HOLDS))
    const own = resolveModelPlan(undefined, { focus: [{ harness: 'claude', model: 'opus' }] })
    await runFocus({ ...setup({ exec, models: { plan: own } }), points: POINTS })
    expect(flag(exec.mock.calls[0], '--model')).toBe('opus')
    exec.mockClear()
    const shared = resolveModelPlan(undefined, { pillars: [{ harness: 'claude', model: 'haiku' }] })
    await runFocus({ ...setup({ exec, models: { plan: shared } }), points: POINTS })
    expect(flag(exec.mock.calls[0], '--model')).toBe('haiku')
  })

  it('retries once, and a step that fails twice leaves every point not checked', async () => {
    const exec = vi.fn(async () => 'not json')
    const { result, answers } = await runFocus({
      ...setup({ exec }),
      points: [
        { point: 'a', origin: 'requester' },
        { point: 'b', origin: 'target:g' },
      ],
    })
    expect(exec).toHaveBeenCalledTimes(4)
    expect(result.error).toBeDefined()
    expect(result.failedAttempts).toHaveLength(4)
    expect(answers.map((entry) => entry.status)).toEqual(['not_checked', 'not_checked'])
  })

  it('gives each target point its own call and keeps the answers in the order asked', async () => {
    const reply = (basis: string, findings: unknown[] = []) =>
      answer({ points: [{ index: 0, status: 'holds', basis, path: 'a.ts', line: 1 }], findings })
    const finding = { severity: 'low', title: 'T', body: 'B' }
    const exec = vi.fn<Exec>(async (...call) => {
      const text = JSON.stringify(call)
      if (text.includes('TARGET ONE')) return reply('one', [finding])
      if (text.includes('TARGET TWO')) return reply('two')
      return answer({
        points: [
          { index: 0, status: 'holds', basis: 'first', path: 'a.ts', line: 1 },
          { index: 1, status: 'holds', basis: 'second', path: 'a.ts', line: 1 },
        ],
        findings: [],
      })
    })
    const { result, answers, calls } = await runFocus({
      ...setup({ exec }),
      points: [
        { point: 'TARGET ONE', origin: 'target:one' },
        { point: 'REQUESTER A', origin: 'requester' },
        { point: 'TARGET TWO', origin: 'target:two' },
        { point: 'REQUESTER B', origin: 'requester' },
      ],
    })
    expect(exec).toHaveBeenCalledTimes(3)
    expect(answers.map((entry) => entry.basis)).toEqual(['one', 'first', 'two', 'second'])
    expect(answers.map((entry) => entry.origin)).toEqual([
      'target:one',
      'requester',
      'target:two',
      'requester',
    ])
    expect(result.error).toBeUndefined()
    expect(result.findings).toHaveLength(1)
    expect(result.usage?.costUsd).toBeCloseTo(1.5)
    // The finding belongs to the call of the first target point and to no other call.
    expect(calls.map((call) => call.answers)).toEqual([[1, 3], [0], [2]])
    expect(calls.map((call) => call.findings.length)).toEqual([0, 1, 0])
    expect(calls[1]?.findings[0]).toBe(result.findings[0])
  })

  it('reports the first failure when every call of a split step throws', async () => {
    const exec = vi.fn<Exec>(async () => {
      throw new Error('spawn failed')
    })
    const { result, answers } = await runFocus({
      ...setup({ exec }),
      points: [
        { point: 'a', origin: 'requester' },
        { point: 'b', origin: 'target:g' },
      ],
    })
    expect(result.error).toBeDefined()
    expect(result.error).toContain('spawn failed')
    expect(answers.map((entry) => entry.status)).toEqual(['not_checked', 'not_checked'])
  })

  it('keeps the answers of the calls that worked when one target call fails twice', async () => {
    const exec = vi.fn<Exec>(async (...call) =>
      JSON.stringify(call).includes('TARGET ONE') ? 'not json' : answer(HOLDS),
    )
    const { result, answers } = await runFocus({
      ...setup({ exec }),
      points: [
        { point: 'TARGET ONE', origin: 'target:one' },
        { point: 'TARGET TWO', origin: 'target:two' },
      ],
    })
    expect(exec).toHaveBeenCalledTimes(3)
    expect(result.error).toBeUndefined()
    expect(result.failedAttempts).toHaveLength(2)
    expect(answers.map((entry) => entry.status)).toEqual(['not_checked', 'holds'])
  })

  it('answers after a retry that works', async () => {
    const exec = vi
      .fn<Exec>()
      .mockResolvedValueOnce('not json')
      .mockResolvedValueOnce(answer(HOLDS))
    const { result, answers } = await runFocus({ ...setup({ exec }), points: POINTS })
    expect(result.failedAttempts).toHaveLength(1)
    expect(answers[0]?.status).toBe('holds')
  })
})

describe('runPillarsAndFocus', () => {
  it('runs the step even when the plan dispatches no pillar', async () => {
    const exec = vi.fn(async () => answer(HOLDS))
    const out = await runPillarsAndFocus(setup({ exec, pillars: [] }), [POINTS[0]!.point])
    expect(exec).toHaveBeenCalledOnce()
    expect(out.results).toEqual([])
    expect(out.judged.map((result) => result.pillar)).toEqual(['focus'])
    expect(out.extraPillars).toEqual(['focus'])
  })

  it('runs no extra step without points', async () => {
    const exec = vi.fn(async () => answer({ findings: [] }))
    const out = await runPillarsAndFocus(setup({ exec }), undefined)
    expect(exec).toHaveBeenCalledOnce()
    expect(out.focus).toBeUndefined()
    expect(out.judged).toBe(out.results)
    expect(out.extraPillars).toEqual([])
  })
})
