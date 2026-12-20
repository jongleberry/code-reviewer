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
    results: [pillar(['src/s2.py'])],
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
  it('sends the files no pillar opened to fresh subagents and records what each pillar read', async () => {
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
      pillars: { opened: string[] }[]
      unopened: string[]
    }
    expect(reads.pillars[0]?.opened).toEqual(['src/s2.py'])
    expect(reads.unopened).toHaveLength(7)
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
          /^Coverage run \d of 2 failed, so \d files were not covered: /u,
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

  it('does not run when every changed source file was opened', async () => {
    const everything = Array.from({ length: 8 }, (_, at) => `src/s${at + 1}.py`)
    const { input, seen } = setup({
      results: [pillar(everything.slice(0, 5)), pillar(everything.slice(5))],
    })
    const covered = await runCoverage(input)
    expect(seen).toEqual([])
    expect(covered.report).toMatchObject({
      ran: false,
      reason: 'no changed source file was left unopened',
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

  it('runs for Codex pillars, whose reads are recorded, and sends only the unopened files', async () => {
    const { input, seen } = setup({
      results: [pillar(['src/s2.py'], 'codex'), pillar(['src/s3.py'], 'claude')],
    })
    const covered = await runCoverage(input)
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

describe('runCoverage unreviewed files', () => {
  const all = Array.from({ length: 8 }, (_, at) => `src/s${at + 1}.py`)

  it('counts none when every unopened file was covered', async () => {
    const covered = await runCoverage(setup().input)
    expect(covered).toMatchObject({ unreviewed: [], changed: 10 })
  })

  it('counts the files the subagent cap left out', async () => {
    const covered = await runCoverage(
      setup({ settings: { enabled: true, maxSubagents: 1, generatedPaths: [] } }).input,
    )
    expect(covered).toMatchObject({ unreviewed: ['src/s1.py'], changed: 10 })
  })

  it('counts the files of a subagent that failed', async () => {
    const { input } = setup({}, async () => 'not json')
    const covered = await runCoverage(input)
    expect(covered.unreviewed.toSorted()).toEqual(all.filter((path) => path !== 'src/s2.py'))
    expect(covered.changed).toBe(10)
  })

  it('counts every unopened file when the pass is off, and a file one pillar opened counts as reviewed', async () => {
    const { input } = setup({
      settings: undefined,
      results: [pillar(['src/s2.py']), pillar(['src/s3.py'], 'codex')],
    })
    const covered = await runCoverage(input)
    expect(covered.unreviewed.toSorted()).toEqual(
      all.filter((path) => path !== 'src/s2.py' && path !== 'src/s3.py'),
    )
  })

  it('counts nothing when a pillar left no record of its reads, or in a light review', async () => {
    const bare: PillarResult = { ...pillar([]) }
    delete bare.ran
    expect(await runCoverage(setup({ results: [bare] }).input)).toMatchObject({
      unreviewed: [],
      changed: 0,
    })
    expect(
      await runCoverage(setup({ settings: undefined, results: [pillar([], 'agy')] }).input),
    ).toMatchObject({ unreviewed: [], changed: 0 })
    expect(await runCoverage(setup({ mode: 'light' }).input)).toMatchObject({
      unreviewed: [],
      changed: 0,
    })
  })

  it('counts nothing when every changed source file was opened', async () => {
    const covered = await runCoverage(setup({ results: [pillar(all)] }).input)
    expect(covered).toMatchObject({ unreviewed: [], changed: 10 })
  })
})
