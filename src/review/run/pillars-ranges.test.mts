import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import { DEFAULT_STEP_MODELS } from '../models.mts'
import type { Pillar } from '../pillar-name.mts'
import { createStepWatch } from '../step-watch.mts'
import { reportIncomplete } from './incomplete.mts'
import { patchOf } from './large-diff-fake-io.mts'
import { sinceFileLine } from './pillar-prompt.mts'
import type { PillarsInput } from './pillars.mts'
import { runPillarsAndFocus } from './review-focus.mts'
import { SHIPPED_RUN_TEXT } from './shipped-run-text.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const finding = (title: string, severity = 'medium') => ({ severity, title, body: 'B' })
const answer = (findings: unknown[], friction: unknown[] = []) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.5,
    num_turns: 4,
    structured_output: { findings, friction },
  })

const promptOf = (args: string[]) => args[1] as string
/** The range a `rules` call was given; 0 for a call of the whole diff. */
const rangeOf = (args: string[]) => Number(/range (\d+) of \d+/u.exec(promptOf(args))?.[1] ?? 0)

function setup(exec: Exec, patches: string[], overrides: Partial<PillarsInput> = {}) {
  const out = mkdtempSync(join(tmpdir(), 'pillars-ranges-'))
  dirs.push(out)
  writeFileSync(join(out, 'diff.patch'), patches.join(''))
  const input: PillarsInput = {
    pillars: [
      { pillar: 'rules', model: 'sonnet' },
      { pillar: 'correctness', model: 'sonnet' },
    ],
    tree: '/tree',
    run: { out, sinceSha: null, hasRules: true },
    mode: 'light',
    jobs: 2,
    contract: 'CONTRACT',
    runText: SHIPPED_RUN_TEXT,
    readPillar: (pillar: Pillar) => `PILLAR ${pillar}`,
    skills: [],
    exec,
    ...overrides,
  }
  return { out, input }
}

const callsFor = (exec: { mock: { calls: unknown[][] } }, pillar: string) =>
  exec.mock.calls
    .map((call) => call[1] as string[])
    .filter((args) => promptOf(args).includes(`PILLAR ${pillar}`))

// Three patches that each fill a range of their own.
const LARGE = ['a.ts', 'b.ts', 'c.ts'].map((path) => patchOf(path, 120_000))

describe('a large diff', () => {
  it('runs a diff that one result holds once, with the whole diff', async () => {
    const exec = vi.fn(async () => answer([]))
    const { out, input } = setup(exec, [patchOf('a.ts', 1000)])
    await runPillarsAndFocus(input, undefined)
    const [only, ...more] = callsFor(exec, 'rules')
    expect(more).toEqual([])
    expect(promptOf(only as string[])).toContain(join(out, 'diff', 'INDEX.md'))
    expect(promptOf(only as string[])).not.toContain(join(out, 'ranges'))
  })

  it('runs rules once per range and the other pillars once, at most `jobs` at once', async () => {
    let running = 0
    let most = 0
    const exec = vi.fn(async () => {
      most = Math.max(most, ++running)
      await new Promise((resolve) => setImmediate(resolve))
      running -= 1
      return answer([])
    })
    const { out, input } = setup(exec, LARGE)
    await runPillarsAndFocus(input, undefined)
    const rules = callsFor(exec, 'rules')
    expect(rules.map(rangeOf).sort((a, b) => a - b)).toEqual([1, 2, 3])
    for (const args of rules) {
      expect(promptOf(args)).toContain(join(out, 'ranges', String(rangeOf(args)), 'INDEX.md'))
    }
    expect(callsFor(exec, 'correctness').map(rangeOf)).toEqual([0])
    expect(most).toBe(2)
  })

  it('merges the ranges into one result, a finding raised twice kept once at its highest', async () => {
    const exec = vi.fn(async (_command: string, args: string[]) =>
      rangeOf(args) === 0
        ? answer([])
        : answer([
            finding('No changelog entry', rangeOf(args) === 2 ? 'high' : 'low'),
            finding(`own ${rangeOf(args)}`),
          ]),
    )
    const { out, input } = setup(exec, LARGE)
    const { results } = await runPillarsAndFocus(input, undefined)
    expect(results.map((result) => result.pillar)).toEqual(['rules', 'correctness'])
    expect(results[0]?.findings.map(({ title, severity }) => [title, severity])).toEqual([
      ['No changelog entry', 'high'],
      ['own 1', 'medium'],
      ['own 2', 'medium'],
      ['own 3', 'medium'],
    ])
    expect(results[0]?.usage?.costUsd).toBe(1.5)
    expect(JSON.parse(readFileSync(join(out, 'pillars', 'rules.json'), 'utf8'))).toMatchObject({
      findings: results[0]?.findings,
    })
    expect(reportIncomplete(results)).toEqual({})
  })

  it('holds the review naming the range that failed, keeping the others', async () => {
    const exec = vi.fn(async (_command: string, args: string[]) => {
      if (rangeOf(args) === 2) throw new Error('broke')
      return answer(
        [finding(`own ${rangeOf(args)}`)],
        rangeOf(args) === 3 ? [{ kind: 'too-large', what: 'c.ts was cut' }] : [],
      )
    })
    const { input } = setup(exec, LARGE)
    const { results } = await runPillarsAndFocus(input, undefined)
    expect(results[0]?.error).toBeUndefined()
    expect(results[0]?.findings.map((entry) => entry.title)).toContain('own 1')
    expect(reportIncomplete(results).incomplete?.reasons).toEqual([
      {
        pillar: 'rules',
        kind: 'too-large',
        detail: 'range 3 of 3 (diff/0003.patch): c.ts was cut',
      },
      {
        pillar: 'rules',
        kind: 'no-answer',
        detail: expect.stringMatching(/^range 2 of 3 \(diff\/0002\.patch\): /u),
      },
    ])
  })

  it('starts no range once the ranges before it reached the cost ceiling', async () => {
    const exec = vi.fn(async () => answer([]))
    const watch = createStepWatch({ now: () => 0, ceilingUsd: 0.4 })
    const { input } = setup(exec, LARGE, {
      jobs: 1,
      models: { ...DEFAULT_STEP_MODELS, watch },
    })
    await runPillarsAndFocus(input, undefined)
    expect(exec).toHaveBeenCalledTimes(1)
    expect(watch.stopped).toBeDefined()
  })

  it('lists a generated file no range could hold as not reviewed', async () => {
    const exec = vi.fn(async () => answer([]))
    const { input } = setup(exec, [patchOf('a.ts', 1000), patchOf('dist/out.js', 400_000)])
    const { results, unread } = await runPillarsAndFocus(input, undefined)
    expect(unread).toEqual([
      { pillar: 'rules', reason: expect.stringContaining('not reviewed: dist/out.js') },
    ])
    expect(promptOf(callsFor(exec, 'rules')[0] as string[])).toContain('"dist/out.js"')
    expect(reportIncomplete(results)).toEqual({})
  })

  it.each([
    ['a follow-up', false],
    ['a follow-up after rewritten history', true],
  ])('gives %s its part of the since-diff, with the follow-up wording', async (_, rewritten) => {
    const exec = vi.fn(async () => answer([]))
    const sinceSha = 'a'.repeat(40)
    const { out, input } = setup(exec, [patchOf('a.ts', 1000)])
    writeFileSync(join(out, 'since.patch'), LARGE.join(''))
    await runPillarsAndFocus(
      { ...input, run: { ...input.run, sinceSha, sinceRewritten: rewritten } },
      undefined,
    )
    const rules = callsFor(exec, 'rules')
    expect(rules.map(rangeOf).sort((a, b) => a - b)).toEqual([1, 2, 3])
    for (const args of rules) {
      const prompt = promptOf(args)
      expect(prompt).toContain(sinceFileLine(out, sinceSha, rewritten))
      expect(prompt).toContain(join(out, 'ranges', String(rangeOf(args)), 'INDEX.md'))
      expect(prompt).toContain(
        `lacks something only when the whole pull request, listed in \`${join(out, 'diff', 'INDEX.md')}\`, lacks it`,
      )
      expect(prompt).not.toContain('only when this whole list lacks it')
    }
  })
})
