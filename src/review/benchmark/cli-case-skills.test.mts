import { afterEach, describe, expect, it, vi } from 'vitest'

import { installOf } from '../run/plugin-install-fake-io.mts'
import { SHIPPED_RUN_MD } from '../run/shipped-run-text.mts'
import { runReviewBenchCli, type PillarBenchDeps } from './cli.mts'

const caseWith = (expectedSkills: string[], unwantedSkills?: string[]) => ({
  id: 'p1',
  repo: 'acme/widgets',
  pr: 1,
  title: 'p1',
  baseSha: 'a'.repeat(40),
  headSha: 'b'.repeat(40),
  kind: 'positive',
  reason: '',
  expected: [{ pillar: 'rules', severity: 'high', path: 'a.ts', lines: null, claim: 'c' }],
  expectedSkills,
  ...(unwantedSkills === undefined ? {} : { unwantedSkills }),
})

const BASE = ['--cases', 'cases.json', '--out', 'out', '--prompts', 'prompts']

function harness(item: unknown) {
  const install = installOf('ratchet-backend', { 'job-queues': {} })
  const listed = JSON.stringify([
    {
      id: 'ratchet-backend@m',
      version: '1',
      enabled: true,
      scope: 'user',
      installPath: install.installPath,
    },
  ])
  const files = new Map([
    ['cases.json', JSON.stringify([item])],
    ['prompts/_run.md', SHIPPED_RUN_MD],
    ['prompts/rules.md', 'R'],
    ['/snap/p1/.review/pr.md', '# T'],
  ])
  const calls: string[][] = []
  const prepared: string[] = []
  const deps: PillarBenchDeps = {
    exec: async (_command, args) => {
      if (args[0] === 'plugin') return listed
      calls.push(args)
      return JSON.stringify({ structured_output: { findings: [] } })
    },
    readFile: (path) => files.get(path) as string,
    writeFile: (path, text) => void files.set(path, text),
    exists: (path) => files.has(path),
    log: () => {},
    prepare: async (found) => {
      prepared.push(found.id)
      return { dir: `/snap/${found.id}`, diff: '', body: '' }
    },
    cwd: () => '/work',
    selection: {
      skills: () => [],
      select: async () => ({ selected: [], available: 0, usage: null }),
    },
    stageRules: async () => 'digest',
  }
  return { deps, calls, prepared }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('runReviewBenchCli skill names', () => {
  it('runs a case whose skills are all installed', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(caseWith(['ratchet-backend:job-queues']))
    await runReviewBenchCli([...BASE, '--pillar', 'rules'], h.deps)
    expect(h.calls).toHaveLength(1)
  })

  it('stops before a snapshot or a model call on a skill that is not installed', async () => {
    const h = harness(caseWith(['ratchet-backend:glide-mq']))
    await expect(runReviewBenchCli([...BASE, '--pillar', 'rules'], h.deps)).rejects.toThrow(
      'case p1: expectedSkills names ratchet-backend:glide-mq',
    )
    expect(h.prepared).toEqual([])
    expect(h.calls).toEqual([])
    const unwanted = harness(caseWith(['ratchet-backend:job-queues'], ['ratchet-backend:old']))
    await expect(runReviewBenchCli([...BASE, '--pillar', 'rules'], unwanted.deps)).rejects.toThrow(
      'case p1: unwantedSkills names ratchet-backend:old',
    )
  })

  it('does not check names on a control run without rules', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(caseWith(['ratchet-backend:glide-mq']))
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--no-rules'], h.deps)
    expect(h.calls).toHaveLength(1)
  })
})
