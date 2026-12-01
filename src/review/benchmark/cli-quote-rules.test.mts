import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { runReviewBenchCli, type PillarBenchDeps } from './cli.mts'

const PLUGIN = fileURLToPath(new URL('../context/fixtures/plugin', import.meta.url))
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
const BASE = ['--cases', 'cases.json', '--out', 'out', '--prompts', 'prompts', '--select']

function harness() {
  const files = new Map([
    ['cases.json', JSON.stringify(CASES)],
    ['prompts/correctness.md', 'CORRECTNESS'],
    ['/snap/p1/.review/pr.md', '# T'],
  ])
  const prompts: string[] = []
  const deps: PillarBenchDeps = {
    exec: async (_command, args) => {
      if (args[0] === 'plugin') {
        return JSON.stringify([
          { id: 'ratchet-workflows@m', enabled: true, scope: 'user', installPath: PLUGIN },
        ])
      }
      prompts.push(args[1] as string)
      return JSON.stringify({ structured_output: { findings: [] } })
    },
    readFile: (path) => files.get(path) as string,
    writeFile: (path, text) => void files.set(path, text),
    exists: (path) => files.has(path),
    log: () => {},
    prepare: async (item) => ({ dir: `/snap/${item.id}`, diff: '', body: '' }),
    cwd: () => '/work',
    selection: {
      skills: () => [{ name: 'ratchet-workflows:sample-rules', description: 'Rules.' }],
      select: async () => ({
        selected: ['ratchet-workflows:sample-rules'],
        available: 1,
        usage: null,
      }),
    },
    stageRules: async () => 'digest',
  }
  return { deps, prompts }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('runReviewBenchCli --quote-rules', () => {
  it('quotes the selected rule text after the pillar text and before the case', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness()
    await runReviewBenchCli([...BASE, '--quote-rules'], h.deps)
    const prompt = h.prompts[0] as string
    expect(prompt).toContain('> - MUST NOT paint a widget twice in one frame.')
    expect(prompt.indexOf('CORRECTNESS')).toBeLessThan(prompt.indexOf('## Rules that apply'))
    expect(prompt.indexOf('## Rules that apply')).toBeLessThan(prompt.indexOf('## Pull request'))
  })

  it('adds nothing without the flag', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness()
    await runReviewBenchCli(BASE, h.deps)
    expect(h.prompts[0]).not.toContain('## Rules that apply')
  })

  it('needs --select and rules', async () => {
    const { deps } = harness()
    await expect(
      runReviewBenchCli(BASE.slice(0, -1).concat('--quote-rules'), deps),
    ).rejects.toThrow('--quote-rules needs --select')
    await expect(runReviewBenchCli([...BASE, '--no-rules', '--quote-rules'], deps)).rejects.toThrow(
      '--no-rules',
    )
  })
})
