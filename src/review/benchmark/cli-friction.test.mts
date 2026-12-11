import { afterEach, describe, expect, it, vi } from 'vitest'

import { runReviewBenchCli, type PillarBenchDeps } from './cli.mts'
import { SHIPPED_RUN_MD } from '../run/shipped-run-text.mts'

const CASE = {
  id: 'p1',
  repo: 'acme/widgets',
  pr: 1,
  title: 'p1',
  baseSha: 'a'.repeat(40),
  headSha: 'b'.repeat(40),
  kind: 'positive',
  reason: '',
  expected: [{ pillar: 'correctness', severity: 'high', path: 'a.ts', lines: null, claim: 'c' }],
}
const ARGS = ['--cases', 'cases.json', '--out', 'out', '--prompts', 'prompts']
const PILLAR = [...ARGS, '--pillar', 'correctness']

const stream = (friction?: unknown) =>
  JSON.stringify({ type: 'result', structured_output: { findings: [], friction } })

function setup(output: string) {
  const files = new Map([
    ['cases.json', JSON.stringify([CASE])],
    ['prompts/_run.md', SHIPPED_RUN_MD],
    ['prompts/correctness.md', 'C'],
    ['/snap/p1/.review/pr.md', '# T'],
  ])
  const deps: PillarBenchDeps = {
    exec: async (_command, args) => (args[0] === 'plugin' ? '[]' : output),
    readFile: (path) => files.get(path) as string,
    writeFile: (path, text) => void files.set(path, text),
    exists: (path) => files.has(path),
    log: () => {},
    prepare: async (item) => ({ dir: `/snap/${item.id}`, diff: '', body: '' }),
    cwd: () => '/work',
    selection: {
      skills: () => [],
      select: async () => ({ selected: [], available: 0, usage: null }),
    },
    stageRules: async () => 'digest',
  }
  return { deps, files }
}

const withExpectation = (files: Map<string, string>, expectedFriction: unknown) =>
  files.set('cases.json', JSON.stringify([{ ...CASE, expectedFriction }]))

afterEach(() => vi.restoreAllMocks())

describe('bench friction', () => {
  it('saves the friction a run reported and grades it as expected', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = setup(stream([{ kind: 'rule-conflict', what: 'Two files disagree.' }]))
    withExpectation(h.files, { pillar: 'correctness', kinds: ['rule-conflict', 'other'] })
    await runReviewBenchCli(PILLAR, h.deps)
    const raw = JSON.parse(h.files.get('out/raw/correctness/p1.json') as string)
    expect(raw.friction).toEqual([{ kind: 'rule-conflict', what: 'Two files disagree.' }])
    const summary = JSON.parse(h.files.get('out/summary.json') as string)[0]
    expect(summary.frictionCases).toEqual([
      {
        id: 'p1',
        expected: 'one of rule-conflict, other',
        reported: [{ kind: 'rule-conflict', what: 'Two files disagree.' }],
        passed: true,
      },
    ])
    expect(h.files.get('out/summary.md')).toContain(
      'Friction:\n\n- correctness p1: as expected: expected one of rule-conflict, other, reported rule-conflict (Two files disagree.)',
    )
  })

  it('fails a case that expects none when the run reported some', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = setup(stream([{ kind: 'other', what: 'The diff had a bug.' }]))
    withExpectation(h.files, 'none')
    await runReviewBenchCli(PILLAR, h.deps)
    expect(h.files.get('out/summary.md')).toContain(
      '- correctness p1: NOT as expected: expected none, reported other (The diff had a bug.)',
    )
  })

  it('passes a case that expects none when the run reported none, with the field absent', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = setup(stream())
    withExpectation(h.files, 'none')
    await runReviewBenchCli(PILLAR, h.deps)
    const raw = JSON.parse(h.files.get('out/raw/correctness/p1.json') as string)
    expect(raw).not.toHaveProperty('friction')
    expect(h.files.get('out/summary.md')).toContain(
      '- correctness p1: as expected: expected none, none reported',
    )
  })

  it('fails a case that expects a kind when the run reported none', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = setup(stream())
    withExpectation(h.files, { pillar: 'correctness', kinds: ['tool-denied'] })
    await runReviewBenchCli(PILLAR, h.deps)
    expect(h.files.get('out/summary.md')).toContain(
      '- correctness p1: NOT as expected: expected one of tool-denied, none reported',
    )
  })

  it('runs the pillar a case names for friction even when it expects no finding from it', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = setup(stream([{ kind: 'rule-conflict', what: 'Two files disagree.' }]))
    h.files.set('prompts/rules.md', 'R')
    h.files.set(
      'cases.json',
      JSON.stringify([
        {
          ...CASE,
          kind: 'negative',
          expected: [],
          expectedFriction: { pillar: 'rules', kinds: ['rule-conflict'] },
        },
      ]),
    )
    await runReviewBenchCli(ARGS, h.deps)
    expect(h.files.has('out/raw/rules/p1.json')).toBe(true)
    expect(h.files.get('out/summary.md')).toContain('- rules p1: as expected')
  })

  it('grades a pillar only when the case names it', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = setup(stream([{ kind: 'tool-denied', what: 'Denied.' }]))
    withExpectation(h.files, { pillar: 'rules', kinds: ['tool-denied'] })
    await runReviewBenchCli(PILLAR, h.deps)
    expect(h.files.get('out/summary.md')).not.toContain('Friction:')
  })

  it('leaves a case without expectedFriction out of the report', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = setup(stream([{ kind: 'tool-denied', what: 'Denied.' }]))
    await runReviewBenchCli(PILLAR, h.deps)
    expect(h.files.get('out/summary.md')).not.toContain('Friction:')
  })
})
