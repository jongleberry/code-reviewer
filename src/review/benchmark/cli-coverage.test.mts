import { afterEach, describe, expect, it, vi } from 'vitest'

import { COVERAGE_MAX_TURNS } from '../coverage.mts'
import { runReviewBenchCli, type PillarBenchDeps } from './cli.mts'

const DIFF = [
  'diff --git a/src/a.mts b/src/a.mts',
  '--- a/src/a.mts',
  '+++ b/src/a.mts',
  '@@ -1 +1,2 @@',
  ' keep',
  '+added',
  'diff --git a/src/paginate.mts b/src/paginate.mts',
  '--- a/src/paginate.mts',
  '+++ b/src/paginate.mts',
  '@@ -1 +1,2 @@',
  ' keep',
  '+added',
].join('\n')

const fixture = (id: string, kind: 'positive' | 'negative', extra: Record<string, unknown>) => ({
  id,
  fixture: `fixtures/${id}`,
  title: id,
  kind,
  reason: '',
  expected:
    kind === 'positive'
      ? [
          {
            pillar: 'coverage',
            severity: 'medium',
            path: 'src/paginate.mts',
            lines: null,
            claim: 'c',
          },
        ]
      : [],
  ...extra,
})
const COVERED = fixture('c1', 'positive', { coverageFiles: ['src/paginate.mts'] })
const CLEAN = fixture('c2', 'negative', { coverageFiles: ['src/a.mts'] })
const PLAIN = fixture('n1', 'negative', {})
const ARGS = ['--cases', 'cases.json', '--out', 'out', '--prompts', 'prompts']
const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1] ?? ''

function setup(cases: unknown[]) {
  const files = new Map([
    ['cases.json', JSON.stringify(cases)],
    ['prompts/coverage.md', 'COVERAGE PROMPT'],
    ['prompts/correctness.md', 'CORRECTNESS PROMPT'],
  ])
  const calls: string[][] = []
  const logs: string[] = []
  const prepared: string[] = []
  const deps: PillarBenchDeps = {
    exec: async (_command, args) => {
      if (args[0] === 'plugin') return '[]'
      calls.push(args)
      return JSON.stringify({
        structured_output: {
          findings: [
            {
              severity: 'medium',
              title: 'drops a row',
              body: 'b',
              path: 'src/paginate.mts',
              line: 2,
            },
          ],
        },
      })
    },
    readFile: (path) => files.get(path) as string,
    writeFile: (path, text) => void files.set(path, text),
    exists: (path) => files.has(path),
    log: (line) => void logs.push(line),
    prepare: async (entry) => {
      prepared.push(entry.id)
      return { dir: `/snap/${entry.id}`, diff: DIFF, body: '' }
    },
    cwd: () => '/work',
    selection: {
      skills: () => [],
      select: async () => ({ selected: [], available: 0, usage: null }),
    },
    stageRules: async () => 'digest',
  }
  return { deps, files, calls, logs, prepared }
}

afterEach(() => vi.restoreAllMocks())

describe('bench --pillar coverage', () => {
  it('runs the live step on the cases that declare coverageFiles, and says which it skipped', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const { deps, files, calls, logs, prepared } = setup([COVERED, CLEAN, PLAIN])
    await runReviewBenchCli([...ARGS, '--pillar', 'coverage'], deps)
    expect(prepared.sort((a, b) => a.localeCompare(b))).toEqual(['c1', 'c2'])
    expect(files.has('out/raw/coverage/c1.json')).toBe(true)
    expect(files.has('out/raw/coverage/c2.json')).toBe(true)
    expect(files.has('out/raw/coverage/n1.json')).toBe(false)
    expect(logs).toContain('coverage: skipped 1 case without coverageFiles: n1')
    const prompt = calls
      .map((args) => args[1] as string)
      .find((text) => text.includes('src/paginate'))
    expect(prompt).toContain('COVERAGE PROMPT')
    expect(prompt).toContain('## Files to cover')
    expect(prompt).toContain('"patch": ".review/diff/0002.patch"')
    expect(prompt).not.toContain('"src/a.mts"')
    for (const args of calls) expect(after(args, '--max-turns')).toBe(String(COVERAGE_MAX_TURNS))
    expect(JSON.parse(files.get('out/summary.json') as string)[0].summary.recall).toBe(1)
    const raw = JSON.parse(files.get('out/raw/coverage/c1.json') as string)
    expect(raw.patches).toEqual({ 'src/paginate.mts': '.review/diff/0002.patch' })
  })

  it('says "cases" when it skips more than one', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const { deps, logs } = setup([COVERED, PLAIN, { ...PLAIN, id: 'n2' }])
    await runReviewBenchCli([...ARGS, '--pillar', 'coverage'], deps)
    expect(logs).toContain('coverage: skipped 2 cases without coverageFiles: n1, n2')
  })

  it('ignores --max-turns, as the live step has its own cap', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const { deps, calls } = setup([COVERED])
    await runReviewBenchCli([...ARGS, '--pillar', 'coverage', '--max-turns', '7'], deps)
    expect(after(calls[0] as string[], '--max-turns')).toBe(String(COVERAGE_MAX_TURNS))
  })

  it('is picked by default when a case expects a coverage finding', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const { deps, files } = setup([COVERED])
    await runReviewBenchCli(ARGS, deps)
    expect(files.has('out/raw/coverage/c1.json')).toBe(true)
  })

  it('is a usage error on a case set that declares no coverageFiles, before any work', async () => {
    const { deps, prepared, calls } = setup([PLAIN])
    const error = await runReviewBenchCli([...ARGS, '--pillar', 'coverage'], deps).catch((e) => e)
    expect(error.message).toBe('bench --pillar coverage needs a case that declares coverageFiles.')
    expect(prepared).toEqual([])
    expect(calls).toEqual([])
  })

  it('stops before any model call when a path is not in the diff', async () => {
    const { deps, calls } = setup([{ ...COVERED, coverageFiles: ['src/missing.mts'] }])
    const error = await runReviewBenchCli([...ARGS, '--pillar', 'coverage'], deps).catch((e) => e)
    expect(error.message).toContain('c1: coverageFiles names src/missing.mts')
    expect(calls).toEqual([])
  })

  it('cannot run with --loads-only, which would send the step cases it has no files for', async () => {
    const { deps, calls } = setup([COVERED, PLAIN])
    const error = await runReviewBenchCli(
      [...ARGS, '--pillar', 'coverage', '--loads-only'],
      deps,
    ).catch((e) => e)
    expect(error.message).toBe('bench --loads-only cannot run the coverage pillar.')
    expect(calls).toEqual([])
  })
})

describe('bench --pillar correctness on a coverage case', () => {
  it('runs the correctness prompt over the whole case and grades it against the coverage finding', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const { deps, files, calls } = setup([COVERED])
    await runReviewBenchCli([...ARGS, '--pillar', 'correctness'], deps)
    const prompt = calls[0]?.[1] as string
    expect(prompt).toContain('CORRECTNESS PROMPT')
    expect(prompt).not.toContain('## Files to cover')
    expect(after(calls[0] as string[], '--max-turns')).toBe('40')
    expect(files.has('out/raw/correctness/c1.json')).toBe(true)
    expect(JSON.parse(files.get('out/summary.json') as string)[0].summary.recall).toBe(1)
  })

  it('records the coverage arm and leaves the comparison arm out of the record', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const { deps, files } = setup([COVERED])
    await runReviewBenchCli(
      [...ARGS, '--pillar', 'coverage', '--pillar', 'correctness', '--record', 'record.json'],
      deps,
    )
    const saved = files.get('record.json') as string
    expect(saved).toContain('"coverage"')
    expect(saved).not.toContain('"correctness"')
  })
})
