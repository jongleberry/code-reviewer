import { afterEach, describe, expect, it, vi } from 'vitest'

import { runReviewBenchCli, type PillarBenchDeps } from './cli.mts'

const CASE = {
  id: 'p1',
  repo: 'acme/widgets',
  pr: 1,
  title: 'p1',
  baseSha: 'a'.repeat(40),
  headSha: 'b'.repeat(40),
  kind: 'positive',
  reason: '',
  expected: [{ pillar: 'security', severity: 'high', path: 'src/a.ts', lines: [5, 6], claim: 'c' }],
  expectedSkills: ['p:s'],
}
const HIT = [
  { pillar: 'security', severity: 'high', title: 'T', body: 'B', path: 'src/a.ts', line: 5 },
]
const SCORE_ONLY = ['--cases', 'cases.json', '--out', 'out', '--pillar', 'security', '--score-only']

function setup(files: Record<string, unknown>) {
  const store = new Map(Object.entries(files).map(([path, value]) => [path, JSON.stringify(value)]))
  const unused = async () => {
    throw new Error('score-only makes no call')
  }
  const deps: PillarBenchDeps = {
    exec: unused,
    readFile: (path) => store.get(path) as string,
    writeFile: (path, text) => void store.set(path, text),
    exists: (path) => store.has(path),
    log: () => {},
    prepare: unused,
    cwd: () => '/work',
    selection: { skills: () => [], select: unused },
    stageRules: unused,
  }
  return { deps, store }
}

afterEach(() => vi.restoreAllMocks())

describe('bench --score-only on a run from another harness', () => {
  it('names the model the saved results record, not the default', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = setup({
      'cases.json': [CASE],
      'out/raw/security/p1.json': { findings: HIT, harness: 'codex', model: 'gpt-x' },
    })
    await runReviewBenchCli(SCORE_ONLY, h.deps)
    const markdown = h.store.get('out/summary.md') as string
    expect(markdown).toContain('Harness: pillar agent on codex, model gpt-x;')
    expect(markdown).not.toContain('model sonnet')
  })

  it('says so when the saved results name several models or none', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const two = setup({
      'cases.json': [CASE, { ...CASE, id: 'p2' }],
      'out/raw/security/p1.json': { findings: HIT, harness: 'codex', model: 'gpt-x' },
      'out/raw/security/p2.json': { findings: HIT, harness: 'codex', model: 'gpt-y' },
    })
    await runReviewBenchCli(SCORE_ONLY, two.deps)
    expect(two.store.get('out/summary.md')).toContain('on codex, models gpt-x and gpt-y;')
    const none = setup({
      'cases.json': [CASE],
      'out/raw/security/p1.json': { findings: HIT, harness: 'codex' },
    })
    await runReviewBenchCli(SCORE_ONLY, none.deps)
    expect(none.store.get('out/summary.md')).toContain('on codex, model not recorded;')
  })

  it('reports skill telemetry the harness did not give as null, with and without --baseline', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = setup({
      'cases.json': [CASE],
      'out/raw/security/p1.json': { findings: HIT, harness: 'codex', model: 'gpt-x' },
      'ctl/raw/security/p1.json': { findings: HIT, skills: [], skillTool: false },
    })
    await runReviewBenchCli(SCORE_ONLY, h.deps)
    const plain = JSON.parse(h.store.get('out/summary.json') as string)[0]
    expect(plain.summary.skills.groundedRecall).toBeNull()
    expect(plain.summary.skills.loaded).toBeNull()
    await runReviewBenchCli([...SCORE_ONLY, '--baseline', 'ctl'], h.deps)
    const paired = JSON.parse(h.store.get('out/summary.json') as string)[0]
    expect(paired.summary.skills.groundedRecall).toBeNull()
    expect(paired.summary.baseline.groundedRecall).toBeNull()
    expect(paired.summary.baseline.lift).toBeNull()
  })
})
