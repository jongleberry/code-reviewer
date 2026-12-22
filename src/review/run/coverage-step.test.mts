import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import { COVERAGE_PILLAR } from '../coverage.mts'
import { resolveModelPlan } from '../models.mts'
import { coveragePillarText, runCoverage, type CoverageInput } from './coverage-step.mts'
import { coverageFilesBlock } from './coverage-prompt.mts'
import type { PillarResult } from './types.mts'
import { SHIPPED_RUN_TEXT } from './shipped-run-text.mts'

const fixture = fileURLToPath(new URL('./fixtures/coverage-pass', import.meta.url))
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const pillar = (reads: string[], harness = 'claude'): PillarResult => ({
  pillar: 'rules',
  model: 'sonnet',
  skills: [],
  reads,
  findings: [],
  usage: null,
  failedAttempts: [],
  ran: { harness, model: 'sonnet', waitedMs: 0 },
})

const answer = (title: string) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.2,
    num_turns: 1,
    structured_output: {
      findings: [{ severity: 'medium', title, body: 'b', path: 'src/s8.py', line: 1 }],
    },
  })

type Seen = { prompt: string }

/** The patch the fixture wrote for the Nth changed file, as a pillar would read it. */
const patchOf = (out: string, at: number) =>
  join(out, 'diff', `${String(at).padStart(4, '0')}.patch`)

function setup(over: Partial<CoverageInput> = {}, exec?: Exec) {
  const out = mkdtempSync(join(tmpdir(), 'coverage-step-'))
  dirs.push(out)
  cpSync(fixture, out, { recursive: true })
  const seen: Seen[] = []
  const run: Exec = async (_command, args) => {
    const prompt = args[1] as string
    seen.push({ prompt })
    return exec === undefined ? answer(`found in run ${seen.length}`) : exec(_command, args, {})
  }
  const input: CoverageInput = {
    settings: { enabled: true, maxSubagents: 3, generatedPaths: [] },
    mode: 'full',
    run: { out, sinceSha: null, hasRules: false },
    tree: join(out, 'tree'),
    results: [pillar([patchOf(out, 2)])],
    contract: 'CONTRACT',
    runText: SHIPPED_RUN_TEXT,
    readPrompt: () => 'COVERAGE prompt text',
    contextFile: undefined,
    models: undefined,
    exec: run,
    ...over,
  }
  return { out, input, seen }
}

describe('runCoverage', () => {
  it('sends the files whose patch no pillar read to fresh subagents and records what each pillar read', async () => {
    const { out, input, seen } = setup()
    const covered = await runCoverage(input)
    expect(seen).toHaveLength(2)
    const prompts = seen.map((entry) => entry.prompt)
    expect(prompts.every((prompt) => prompt.includes('COVERAGE prompt text'))).toBe(true)
    expect(prompts.some((prompt) => prompt.includes('"src/s2.py"'))).toBe(false)
    expect(covered.report).toMatchObject({ ran: true, subagents: 2, leftOut: [], failed: [] })
    expect(covered.report.covered.toSorted()).toEqual([
      'src/s1.py',
      'src/s3.py',
      'src/s4.py',
      'src/s5.py',
      'src/s6.py',
      'src/s7.py',
      'src/s8.py',
    ])
    expect(covered.result?.findings.map((finding) => finding.pillar)).toEqual([
      COVERAGE_PILLAR,
      COVERAGE_PILLAR,
    ])
    expect(covered.report.costUsd).toBeCloseTo(0.4)
    expect(covered.skipped).toEqual([])
    const reads = JSON.parse(readFileSync(join(out, 'reads.json'), 'utf8')) as {
      pillars: { patchesRead: string[] }[]
      unread: { path: string; patch: string }[]
    }
    expect(reads.pillars[0]?.patchesRead).toEqual(['src/s2.py'])
    expect(reads.unread).toHaveLength(7)
    expect(reads.unread[0]).toEqual({ path: 'src/s8.py', patch: patchOf(out, 8) })
  })

  it.each([
    { name: 'priced then unpriced', unpriced: 2 },
    { name: 'unpriced then priced', unpriced: 1 },
  ])('marks the coverage cost partial for $name', async ({ unpriced }) => {
    let calls = 0
    const { input } = setup({}, async () => {
      calls += 1
      return calls === unpriced
        ? JSON.stringify({ type: 'result', num_turns: 1, structured_output: { findings: [] } })
        : answer('priced')
    })
    const covered = await runCoverage(input)
    expect(covered.report.costUsd).toBeCloseTo(0.2)
    expect(covered.report.partialCost).toBe(true)
  })

  it('leaves the coverage cost complete when every subagent is priced', async () => {
    const covered = await runCoverage(setup().input)
    expect(covered.report.partialCost).toBeUndefined()
  })

  it('joins the friction of the subagents that answered', async () => {
    const { input } = setup({}, async () =>
      JSON.stringify({
        type: 'result',
        structured_output: {
          findings: [],
          friction: [{ kind: 'too-large', what: 'A file was too large.' }],
        },
      }),
    )
    const covered = await runCoverage(input)
    expect(covered.result?.friction).toEqual([
      { kind: 'too-large', what: 'A file was too large.' },
      { kind: 'too-large', what: 'A file was too large.' },
    ])
  })

  it('names the files the cap left out', async () => {
    const { input, seen } = setup({
      settings: { enabled: true, maxSubagents: 1, generatedPaths: [] },
    })
    const covered = await runCoverage(input)
    expect(seen).toHaveLength(1)
    expect(covered.report).toMatchObject({ subagents: 1, leftOut: ['src/s1.py'] })
    expect(covered.report.covered).toHaveLength(6)
  })

  it('lists a failed subagent under skipped with its files and goes on with the rest', async () => {
    const { input } = setup({}, async (_command, args) =>
      (args[1] as string).includes('"src/s8.py"') ? 'not json' : answer('kept'),
    )
    const covered = await runCoverage(input)
    expect(covered.report.ran).toBe(true)
    expect(covered.report.failed).toContain('src/s8.py')
    expect(covered.report.covered).toHaveLength(7 - covered.report.failed.length)
    expect(covered.result?.findings.map((finding) => finding.title)).toEqual(['kept'])
    expect(covered.result?.error).toBeUndefined()
    expect(covered.skipped).toEqual([
      {
        pillar: COVERAGE_PILLAR,
        reason: expect.stringMatching(
          /^Coverage run \d of 2 failed, so the coverage pass did not read \d files: /u,
        ),
      },
    ])
  })

  it('reports every file as not covered when all subagents fail', async () => {
    const { input } = setup({}, async () => 'not json')
    const covered = await runCoverage(input)
    expect(covered.report).toMatchObject({ ran: true, covered: [], costUsd: null })
    expect(covered.report.failed).toHaveLength(7)
    expect(covered.result?.error).toBeDefined()
    expect(covered.result?.findings).toEqual([])
    expect(covered.skipped).toHaveLength(2)
  })

  it('names an unknown harness when a pillar has no record of one', async () => {
    const bare: PillarResult = { ...pillar([]) }
    delete bare.ran
    const covered = await runCoverage(setup({ results: [bare] }).input)
    expect(covered.report.reason).toContain('an unknown harness')
  })

  it('does not run when every changed source patch was read', async () => {
    const { out, input, seen } = setup()
    const everything = Array.from({ length: 8 }, (_, at) => patchOf(out, at + 1))
    const covered = await runCoverage({
      ...input,
      results: [pillar(everything.slice(0, 5)), pillar(everything.slice(5))],
    })
    expect(seen).toEqual([])
    expect(covered.report).toMatchObject({
      ran: false,
      reason: 'no changed source file had an unread patch',
    })
    expect(covered.result).toBeUndefined()
  })

  it('does not run in a light review, and does not write reads there', async () => {
    const { out, input, seen } = setup({ mode: 'light' })
    expect((await runCoverage(input)).report).toMatchObject({ ran: false, reason: 'light review' })
    expect(seen).toEqual([])
    expect(existsSync(join(out, 'reads.json'))).toBe(false)
  })

  it.each([
    ['switched off', { enabled: false, maxSubagents: 3, generatedPaths: [] }],
    ['switched off', undefined],
  ])('does not run when it is %s, but still records the reads', async (reason, settings) => {
    const { out, input, seen } = setup({ settings })
    expect((await runCoverage(input)).report).toMatchObject({ ran: false, reason })
    expect(seen).toEqual([])
    expect(existsSync(join(out, 'reads.json'))).toBe(true)
  })

  it('runs for Codex pillars, whose reads are recorded, and sends only the unread patches', async () => {
    const { out, input, seen } = setup()
    const covered = await runCoverage({
      ...input,
      results: [pillar([patchOf(out, 2)], 'codex'), pillar([patchOf(out, 3)], 'claude')],
    })
    expect(covered.report).toMatchObject({ ran: true, failed: [] })
    expect(covered.report.covered).not.toContain('src/s2.py')
    expect(covered.report.covered).not.toContain('src/s3.py')
    expect(seen.length).toBeGreaterThan(0)
  })

  it('points every Codex coverage call at the staged rule skill index', async () => {
    const plan = resolveModelPlan(undefined, {
      coverage: [{ harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true }],
    })
    const prompts: string[] = []
    const { out, input } = setup({ models: { plan } }, async (_command, args) => {
      prompts.push(args.at(-1) as string)
      writeFileSync(args[args.indexOf('-o') + 1] as string, JSON.stringify({ findings: [] }))
      return JSON.stringify({ type: 'turn.completed', usage: {} })
    })
    mkdirSync(join(out, 'rule-skills'))
    const index = join(out, 'rule-skills', 'INDEX.md')
    writeFileSync(index, '- team:locks: team/locks/SKILL.md')
    await runCoverage(input)
    expect(prompts).toHaveLength(2)
    for (const prompt of prompts) expect(prompt).toContain(index)
  })

  it('keeps the shell commands of subagents on Codex, in run order', async () => {
    const codex = resolveModelPlan(undefined, {
      coverage: [{ harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true }],
    })
    const command = (cmd: string) =>
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'i',
          type: 'command_execution',
          command: cmd,
          aggregated_output: 'x'.repeat(call),
          exit_code: 0,
        },
      })
    let call = 0
    const { input } = setup({ models: { plan: codex } }, async (_command, args) => {
      call += 1
      writeFileSync(args[args.indexOf('-o') + 1] as string, JSON.stringify({ findings: [] }))
      return [
        command(`rg -n run${call} src`),
        JSON.stringify({ type: 'turn.completed', usage: {} }),
      ].join('\n')
    })
    const covered = await runCoverage(input)
    expect(covered.result?.commandOutputBytes).toEqual([1, 2])
    expect(covered.result?.commands).toEqual(['exit 0: rg -n run1 src', 'exit 0: rg -n run2 src'])
  })

  it('does not run when a pillar ran on a harness that records no reads', async () => {
    const { input, seen } = setup({ results: [pillar([], 'grok')] })
    const covered = await runCoverage(input)
    expect(seen).toEqual([])
    expect(covered.report.reason).toContain('rules pillar ran on grok')
  })
})

describe('coveragePillarText', () => {
  it('is the prompt then the files block, the text every subagent is given', () => {
    const files = [{ path: 'src/a.mts', lines: 2, patch: '/run/diff/0001.patch' }]
    expect(coveragePillarText('PROMPT', files)).toBe(`PROMPT\n\n${coverageFilesBlock(files)}`)
  })
})

describe('runCoverage selection by unread patch', () => {
  it('does not count a read of the file itself, only of its patch', async () => {
    const { out, input, seen } = setup()
    await runCoverage({
      ...input,
      results: [pillar(['src/s2.py', 'src/s3.py', patchOf(out, 4)])],
    })
    const prompts = seen.map((entry) => entry.prompt).join('\n')
    expect(prompts).toContain('"src/s2.py"')
    expect(prompts).toContain('"src/s3.py"')
    expect(prompts).not.toContain('"src/s4.py"')
  })

  it('leaves out the files a coverage subagent could not hold, and names them', async () => {
    const covered = await runCoverage(
      setup({ settings: { enabled: true, maxSubagents: 1, generatedPaths: [] } }).input,
    )
    expect(covered.report.leftOut).toEqual(['src/s1.py'])
  })

  it('runs no subagent when every source patch was read, and records no unread file', async () => {
    const { out, input, seen } = setup()
    const results = Array.from({ length: 8 }, (_, at) => patchOf(out, at + 1))
    const covered = await runCoverage({ ...input, results: [pillar(results)] })
    expect(seen).toHaveLength(0)
    expect(covered.report).toMatchObject({
      ran: false,
      reason: 'no changed source file had an unread patch',
    })
    const reads = JSON.parse(readFileSync(join(out, 'reads.json'), 'utf8')) as { unread: unknown[] }
    expect(reads.unread).toEqual([])
  })

  it('runs nothing when a pillar left no record of its reads, or in a light review', async () => {
    const bare: PillarResult = { ...pillar([]) }
    delete bare.ran
    expect((await runCoverage(setup({ results: [bare] }).input)).report.ran).toBe(false)
    expect((await runCoverage(setup({ mode: 'light' }).input)).report.ran).toBe(false)
  })
})
