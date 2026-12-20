import { afterEach, describe, expect, it, vi } from 'vitest'

import { runReviewVerifierBenchCli } from './verifier-cli.mts'
import type { VerifierBenchDeps } from './verifier-snapshot.mts'

const item = (id: string) => ({
  id,
  repo: 'acme/widgets',
  pr: 1,
  title: id,
  baseSha: 'a'.repeat(40),
  headSha: 'b'.repeat(40),
  kind: 'negative',
  reason: '',
  expected: [],
})
const FINDING = { pillar: 'design', severity: 'high', title: 'T', body: 'B' }

afterEach(() => {
  vi.restoreAllMocks()
})

describe('bench-verifier saved rules source', () => {
  it('stores the rules source of the findings in the saved output', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const store = new Map<string, string>([
      ['cases.json', JSON.stringify([item('n1'), item('n2')])],
      ['refs/verifier.md', 'VERIFIER'],
      ['refs/pillars/_contract.md', 'CONTRACT'],
      ['refs/pillars/congruence.md', 'CONGRUENCE'],
      ['f/raw/design/n1.json', JSON.stringify({ findings: [FINDING], rulesDir: '/rules' })],
      ['f/raw/design/n2.json', JSON.stringify({ findings: [FINDING] })],
    ])
    const deps = {
      exec: async (_command: string, args: string[]) =>
        args[0] === 'plugin'
          ? JSON.stringify([{ id: 'rules@m', version: '1.0.0', enabled: true }])
          : JSON.stringify({
              structured_output: { summary: 's', findings: [{ ...FINDING, sources: [0] }] },
            }),
      readFile: (path: string) => store.get(path) as string,
      writeFile: (path: string, text: string) => void store.set(path, text),
      exists: (path: string) => store.has(path),
      log: () => {},
      prepare: async (found: { id: string }) => ({ dir: `/snap/${found.id}`, diff: '', body: '' }),
      stageRules: async () => 'digest',
    } as unknown as VerifierBenchDeps
    await runReviewVerifierBenchCli(
      ['--cases', 'cases.json', '--findings-from', 'f', '--out', 'o', '--prompts', 'refs'],
      deps,
    )
    expect(JSON.parse(store.get('o/raw/n1.json') as string).rulesDir).toBe('/rules')
    expect(JSON.parse(store.get('o/raw/n2.json') as string)).not.toHaveProperty('rulesDir')
  })
})
