import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { runCoverage, type CoverageInput } from './coverage-step.mts'
import { renderCoverage } from './coverage-render.mts'
import { SHIPPED_RUN_TEXT } from './shipped-run-text.mts'
import type { PillarResult } from './types.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** `src/f1.py` to `src/fN.py`, with as many added lines as their number. */
const source = (count: number) => Array.from({ length: count }, (_, at) => `src/f${at + 1}.py`)
const linesOf = (path: string) => Number(/(\d+)\.\w+$/u.exec(path)?.[1] ?? 1)

/** A run of `paths`, where the one pillar read the patch of every path `unread` does not name. */
function setup(
  paths: readonly string[],
  unread: readonly string[],
  over: Partial<CoverageInput> = {},
  harness = 'claude',
) {
  const out = mkdtempSync(join(tmpdir(), 'second-look-'))
  dirs.push(out)
  const diff = paths.map((path) => {
    mkdirSync(dirname(join(out, 'tree', path)), { recursive: true })
    writeFileSync(join(out, 'tree', path), 'x\n')
    const added = '+line\n'.repeat(linesOf(path))
    return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1 @@\n${added}`
  })
  writeFileSync(join(out, 'diff.patch'), diff.join(''))
  writeFileSync(join(out, 'since.patch'), diff.join(''))
  const pillar: PillarResult = {
    pillar: 'rules',
    model: 'sonnet',
    skills: [],
    reads: paths.flatMap((path, at) =>
      unread.includes(path) ? [] : [join(out, 'diff', `${String(at + 1).padStart(4, '0')}.patch`)],
    ),
    findings: [],
    usage: null,
    failedAttempts: [],
    ran: { harness, model: 'sonnet', waitedMs: 0 },
  }
  const prompts: string[] = []
  const input: CoverageInput = {
    settings: { enabled: true, maxSubagents: 1, generatedPaths: [] },
    mode: 'full',
    run: { out, sinceSha: null, hasRules: false },
    tree: join(out, 'tree'),
    results: [pillar],
    contract: 'CONTRACT',
    runText: SHIPPED_RUN_TEXT,
    readPrompt: () => 'COVERAGE',
    contextFile: undefined,
    models: undefined,
    exec: async (_command, args) => {
      prompts.push(args[1] as string)
      return JSON.stringify({ type: 'result', structured_output: { findings: [] } })
    },
    ...over,
  }
  return { out, input, prompts }
}

describe('the second look of a large pull request', () => {
  it('gives read source files to the pass, largest first, and leaves none out as unread', async () => {
    const covered = await runCoverage(setup(source(25), []).input)
    expect(covered.report.covered.toSorted()).toStrictEqual(source(25).slice(19).toSorted())
    expect(covered.report.leftOut).toStrictEqual([])
  })

  it('fills the cap with unread files before larger read ones', async () => {
    const covered = await runCoverage(setup(source(25), ['src/f1.py', 'src/f2.py']).input)
    expect(covered.report.covered.toSorted()).toStrictEqual(
      ['src/f1.py', 'src/f2.py', 'src/f22.py', 'src/f23.py', 'src/f24.py', 'src/f25.py'].toSorted(),
    )
  })

  it('names as left out only files no pillar read', async () => {
    const covered = await runCoverage(setup(source(25), source(8)).input)
    expect(covered.report.leftOut.toSorted()).toStrictEqual(['src/f1.py', 'src/f2.py'])
    expect(renderCoverage(covered.report).join('')).toContain(
      'Left out by the cap: `src/f2.py`, `src/f1.py`.',
    )
  })

  it('counts every changed file toward the size, not only source files', async () => {
    const docs = Array.from({ length: 23 }, (_, at) => `docs/page${at + 1}.md`)
    const covered = await runCoverage(setup([...source(1), 'pnpm-lock.yaml', ...docs], []).input)
    expect(covered.report.covered).toStrictEqual(['src/f1.py'])
  })

  it('does not run a second look below 25 changed files', async () => {
    const { input, prompts } = setup(source(24), [])
    expect((await runCoverage(input)).report.ran).toBe(false)
    expect(prompts).toStrictEqual([])
  })

  it('does not give a follow-up a second look', async () => {
    const { out, input } = setup(source(25), [])
    const covered = await runCoverage({
      ...input,
      run: { out, sinceSha: '1'.repeat(40), hasRules: false },
      results: input.results.map((result) => ({
        ...result,
        reads: (result.reads ?? []).map((read) => read.replace('/diff/', '/since/')),
      })),
    })
    expect(covered.report).toMatchObject({ ran: false })
  })

  it('takes the largest files when a pillar records no reads, and calls none unread', async () => {
    const covered = await runCoverage(setup(source(25), [], {}, 'grok').input)
    expect(covered.report.covered.toSorted()).toStrictEqual(source(25).slice(19).toSorted())
    expect(covered.report.leftOut).toStrictEqual([])
  })

  it('stays off when the pass is switched off', async () => {
    const settings = { enabled: false, maxSubagents: 1, generatedPaths: [] }
    const { input, prompts } = setup(source(25), [], { settings })
    expect((await runCoverage(input)).report.reason).toBe('switched off')
    expect(prompts).toStrictEqual([])
  })

  it('does not run when a large pull request changes no source file', async () => {
    const docs = Array.from({ length: 25 }, (_, at) => `docs/page${at + 1}.md`)
    expect((await runCoverage(setup(docs, []).input)).report.reason).toBe('no source file changed')
  })
})
