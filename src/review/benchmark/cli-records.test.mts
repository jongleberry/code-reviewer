import { afterEach, describe, expect, it, vi } from 'vitest'

import { ExecError } from './exec.mts'
import { runReviewBenchCli, type PillarBenchDeps } from './cli.mts'
import { SHIPPED_RUN_MD } from '../run/shipped-run-text.mts'

const CASES = [
  {
    id: 'p1',
    repo: 'acme/widgets',
    pr: 1,
    title: 'p1',
    baseSha: 'a'.repeat(40),
    headSha: 'b'.repeat(40),
    kind: 'positive',
    reason: '',
    expected: [{ pillar: 'correctness', severity: 'high', path: 'a.ts', lines: null, claim: 'c' }],
  },
]
const ARGS = ['--cases', 'cases.json', '--out', 'out', '--prompts', 'prompts']
const PILLAR = [...ARGS, '--pillar', 'correctness']

const tool = (name: string, input: unknown, id: string) => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', name, input, id }] },
})
const result = (id: string) => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: id }] },
})

const STREAM = [
  tool('Read', { file_path: '/snap/p1/a.ts' }, 'r1'),
  result('r1'),
  tool('Grep', { pattern: 'retry', glob: '*.ts' }, 'g1'),
  result('g1'),
  tool('Bash', { command: 'git log -S retry' }, 'b1'),
  result('b1'),
  { type: 'result', structured_output: { findings: [] } },
]
  .map((event) => JSON.stringify(event))
  .join('\n')

function setup() {
  const files = new Map([
    ['cases.json', JSON.stringify(CASES)],
    ['prompts/_run.md', SHIPPED_RUN_MD],
    ['prompts/correctness.md', 'C'],
    ['/snap/p1/.review/pr.md', '# T'],
  ])
  const deps: PillarBenchDeps = {
    exec: async (_command, args) => (args[0] === 'plugin' ? '[]' : STREAM),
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

afterEach(() => vi.restoreAllMocks())

describe('bench run records', () => {
  it('saves the searches and shell commands of a run', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = setup()
    await runReviewBenchCli(PILLAR, h.deps)
    const raw = JSON.parse(h.files.get('out/raw/correctness/p1.json') as string)
    expect(raw.searches).toEqual(['retry glob *.ts'])
    expect(raw.commands).toEqual(['allowed: git log -S retry'])
    expect(raw).not.toHaveProperty('commandOutputBytes')
    const summary = JSON.parse(h.files.get('out/summary.json') as string)[0]
    expect(summary.summary.recall).toBe(0)
  })

  it('saves no commands for a harness that does not record them', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = setup()
    h.deps.exec = async (_command, args) =>
      args[0] === 'plugin' ? '[]' : JSON.stringify({ structuredOutput: { findings: [] } })
    await runReviewBenchCli([...PILLAR, '--harness', 'grok', '--model', 'm'], h.deps)
    const raw = JSON.parse(h.files.get('out/raw/correctness/p1.json') as string)
    expect(raw).not.toHaveProperty('commands')
  })

  describe('a cut run', () => {
    const cut = (...events: object[]) => events.map((event) => JSON.stringify(event)).join('\n')
    const calls = [
      tool('Bash', { command: 'git log -S retry' }, 'b1'),
      result('b1'),
      tool('Bash', { command: 'git grep retry' }, 'b2'),
    ]
    const run = async (exec: PillarBenchDeps['exec']) => {
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
      const h = setup()
      h.deps.exec = async (command, args, options) =>
        args[0] === 'plugin' ? '[]' : exec(command, args, options)
      await runReviewBenchCli(PILLAR, h.deps)
      return JSON.parse(h.files.get('out/raw/correctness/p1.json') as string)
    }

    it('keeps the shell calls of a run that hit the turn cap, with the one that got no result', async () => {
      const stdout = cut(...calls, { type: 'result', subtype: 'error_max_turns', is_error: true })
      const raw = await run(async () => {
        throw new ExecError('claude exited with 1', 1, stdout, null)
      })
      expect(raw.error).toContain('error_max_turns')
      expect(raw.commands).toEqual(['allowed: git log -S retry', 'no result: git grep retry'])
    })

    it('keeps the shell calls of a run that ended with no answer after its agent finished', async () => {
      const stdout = cut(tool('Agent', {}, 'a1'), ...calls, {
        type: 'result',
        structured_output: { findings: [] },
      })
      const raw = await run(async () => stdout)
      expect(raw.error).toContain('incomplete')
      expect(raw.commands).toEqual(['allowed: git log -S retry', 'no result: git grep retry'])
    })
  })
})
