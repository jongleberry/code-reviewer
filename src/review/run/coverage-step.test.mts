import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import { COVERAGE_PILLAR } from '../coverage.mts'
import { resolveModelPlan } from '../models.mts'
import { coveragePillarText, runCoverage, type CoverageInput } from './coverage-step.mts'
import { coverageFilesBlock } from './coverage-prompt.mts'
import { renderCoverage } from './coverage-render.mts'
import { SHIPPED_RUN_TEXT } from './shipped-run-text.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const answer = (title: string) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.2,
    num_turns: 1,
    structured_output: {
      findings: [{ severity: 'medium', title, body: 'b', path: 'src/f8.py', line: 1 }],
    },
  })

/** `src/f1.py` to `src/fN.py`, with as many added lines as their number. */
const source = (count: number) => Array.from({ length: count }, (_, at) => `src/f${at + 1}.py`)
const docs = (count: number) => Array.from({ length: count }, (_, at) => `docs/page${at + 1}.md`)
const linesOf = (path: string) => Number(/(\d+)\.\w+$/u.exec(path)?.[1] ?? 1)

/** Eight source files among 25 changed ones: enough for the pass, and two subagents. */
const LARGE = [...source(8), ...docs(17)]

const patch = (paths: readonly string[]) =>
  paths
    .map((path) => {
      const added = '+line\n'.repeat(linesOf(path))
      return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1 @@\n${added}`
    })
    .join('')

function setup(over: Partial<CoverageInput> = {}, exec?: Exec, paths: readonly string[] = LARGE) {
  const out = mkdtempSync(join(tmpdir(), 'coverage-step-'))
  dirs.push(out)
  for (const path of paths) {
    mkdirSync(dirname(join(out, 'tree', path)), { recursive: true })
    writeFileSync(join(out, 'tree', path), 'x\n')
  }
  writeFileSync(join(out, 'diff.patch'), patch(paths))
  const prompts: string[] = []
  const run: Exec = async (command, args, options) => {
    prompts.push(args[1] as string)
    return exec === undefined
      ? answer(`found in run ${prompts.length}`)
      : exec(command, args, options)
  }
  const input: CoverageInput = {
    settings: { enabled: true, maxSubagents: 3, generatedPaths: [] },
    mode: 'full',
    run: { out, sinceSha: null, hasRules: false },
    tree: join(out, 'tree'),
    contract: 'CONTRACT',
    runText: SHIPPED_RUN_TEXT,
    readPrompt: () => 'COVERAGE prompt text',
    contextFile: undefined,
    models: undefined,
    exec: run,
    ...over,
  }
  return { out, input, prompts }
}

describe('runCoverage', () => {
  it('sends the changed source files to fresh subagents', async () => {
    const { input, prompts } = setup()
    const covered = await runCoverage(input)
    expect(prompts).toHaveLength(2)
    expect(prompts.every((prompt) => prompt.includes('COVERAGE prompt text'))).toBe(true)
    expect(prompts.some((prompt) => prompt.includes('docs/page'))).toBe(false)
    expect(covered.report).toMatchObject({ ran: true, subagents: 2, leftOut: [], failed: [] })
    expect(covered.report.covered.toSorted()).toEqual(source(8))
    expect(covered.result?.findings.map((finding) => finding.pillar)).toEqual([
      COVERAGE_PILLAR,
      COVERAGE_PILLAR,
    ])
    expect(covered.report.costUsd).toBeCloseTo(0.4)
    expect(covered.skipped).toEqual([])
  })

  it('does not run at 24 changed files', async () => {
    const { input, prompts } = setup({}, undefined, source(24))
    expect((await runCoverage(input)).report).toMatchObject({
      ran: false,
      reason: 'fewer than 25 changed files',
    })
    expect(prompts).toStrictEqual([])
  })

  it('takes the largest source files at 25 changed files, and names what the cap left out', async () => {
    const settings = { enabled: true, maxSubagents: 1, generatedPaths: [] }
    const covered = await runCoverage(setup({ settings }, undefined, source(25)).input)
    expect(covered.report.covered.toSorted()).toStrictEqual(source(25).slice(19).toSorted())
    expect(covered.report.leftOut).toStrictEqual(source(19).toReversed())
    expect(renderCoverage(covered.report).join('')).toContain('Left out by the cap: `src/f19.py`,')
  })

  it('counts every changed file toward the size, not only source files', async () => {
    const paths = [...source(1), 'pnpm-lock.yaml', ...docs(23)]
    const covered = await runCoverage(setup({}, undefined, paths).input)
    expect(covered.report.covered).toStrictEqual(['src/f1.py'])
  })

  it.each([
    [24, false],
    [25, true],
  ])('sizes a follow-up by its own diff of %i files', async (count, ran) => {
    const { out, input } = setup({}, undefined, source(30))
    writeFileSync(join(out, 'since.patch'), patch(source(count)))
    const covered = await runCoverage({
      ...input,
      run: { out, sinceSha: '1'.repeat(40), hasRules: false },
    })
    expect(covered.report.ran).toBe(ran)
  })

  it('does not run when no source file changed', async () => {
    const covered = await runCoverage(setup({}, undefined, docs(25)).input)
    expect(covered.report.reason).toBe('no source file changed')
    expect(covered.result).toBeUndefined()
  })

  it('does not run in a light review', async () => {
    const { input, prompts } = setup({ mode: 'light' })
    expect((await runCoverage(input)).report).toMatchObject({ ran: false, reason: 'light review' })
    expect(prompts).toEqual([])
  })

  it.each([
    ['disabled', { enabled: false, maxSubagents: 3, generatedPaths: [] }],
    ['absent', undefined],
  ])('is switched off with a setting that is %s', async (_, settings) => {
    const { input, prompts } = setup({ settings })
    expect((await runCoverage(input)).report).toMatchObject({ ran: false, reason: 'switched off' })
    expect(prompts).toEqual([])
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

  it('lists a failed subagent under skipped with its files and goes on with the rest', async () => {
    const { input } = setup({}, async (_command, args) =>
      (args[1] as string).includes('"src/f8.py"') ? 'not json' : answer('kept'),
    )
    const covered = await runCoverage(input)
    expect(covered.report.ran).toBe(true)
    expect(covered.report.failed).toContain('src/f8.py')
    expect(covered.report.covered).toHaveLength(8 - covered.report.failed.length)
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
    expect(covered.report.failed).toHaveLength(8)
    expect(covered.result?.error).toBeDefined()
    expect(covered.result?.findings).toEqual([])
    expect(covered.skipped).toHaveLength(2)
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
})

describe('coveragePillarText', () => {
  it('is the prompt then the files block, the text every subagent is given', () => {
    const files = [{ path: 'src/a.mts', lines: 2, patch: '/run/diff/0001.patch' }]
    expect(coveragePillarText('PROMPT', files)).toBe(`PROMPT\n\n${coverageFilesBlock(files)}`)
  })
})
