import { afterEach, describe, expect, it, vi } from 'vitest'

import { runReviewBenchCli, type PillarBenchDeps } from './cli.mts'
import { SHIPPED_RUN_MD } from '../run/shipped-run-text.mts'

const item = (id: string, kind: 'positive' | 'negative', pillar = 'guard') => ({
  id,
  repo: 'acme/widgets',
  pr: 1,
  title: id,
  baseSha: 'a'.repeat(40),
  headSha: 'b'.repeat(40),
  kind,
  reason: '',
  expected:
    kind === 'positive' ? [{ pillar, severity: 'low', path: 'a.ts', lines: null, claim: 'c' }] : [],
})
const CASES = [
  item('g1', 'positive'),
  item('p1', 'positive', 'correctness'),
  item('n1', 'negative'),
]
const ARGS = ['--cases', 'cases.json', '--out', 'out', '--prompts', 'prompts']

function setup(cases: unknown[]) {
  const files = new Map([
    ['cases.json', JSON.stringify(cases)],
    ['prompts/_run.md', SHIPPED_RUN_MD],
    ['prompts/guard.md', 'G'],
  ])
  const prepared: string[] = []
  const deps: PillarBenchDeps = {
    exec: async (_command, args) =>
      args[0] === 'plugin' ? '[]' : JSON.stringify({ structured_output: { findings: [] } }),
    readFile: (path) => files.get(path) ?? '# T',
    writeFile: (path, text) => void files.set(path, text),
    exists: (path) => files.has(path),
    log: () => {},
    prepare: async (entry) => {
      prepared.push(entry.id)
      return { dir: `/snap/${entry.id}`, diff: '', body: '' }
    },
    cwd: () => '/work',
    selection: {
      skills: () => [],
      select: async () => ({ selected: [], available: 0, usage: null }),
    },
    stageRules: async () => 'digest',
  }
  return { deps, files, prepared }
}

afterEach(() => vi.restoreAllMocks())

describe('bench --pillar guard', () => {
  it('runs on the cases that expect a guard finding and on every negative, not on other positives', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const { deps, files, prepared } = setup(CASES)
    await runReviewBenchCli([...ARGS, '--pillar', 'guard'], deps)
    expect(prepared.sort((a, b) => a.localeCompare(b))).toEqual(['g1', 'n1'])
    expect(files.has('out/raw/guard/g1.json')).toBe(true)
    expect(files.has('out/raw/guard/n1.json')).toBe(true)
    expect(files.has('out/raw/guard/p1.json')).toBe(false)
  })

  it('is picked by default when a case expects it', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const { deps, files } = setup([item('g1', 'positive')])
    await runReviewBenchCli(ARGS, deps)
    expect(files.has('out/raw/guard/g1.json')).toBe(true)
  })
})
