import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SkillChoice } from '../run/types.mts'
import { parseResults } from './results-record.mts'
import { runReviewSelectionBenchCli, type SelectionBenchDeps } from './selection-cli.mts'

const SHA_A = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)
const DIFF = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-x\n+y\n'
const PLUGINS = JSON.stringify([
  { id: 'rules@m', version: '1', enabled: true, scope: 'user', installPath: '/p/skills' },
])

const item = (id: string, extra: Record<string, unknown>) => ({
  id,
  repo: 'acme/widgets',
  pr: 1,
  title: id,
  baseSha: SHA_A,
  headSha: SHA_B,
  kind: 'negative',
  expected: [],
  ...extra,
})

const CASES = [
  item('s1', { expectedSkills: ['rules:one'], unwantedSkills: ['rules:two'] }),
  item('t1', { expectedTargets: ['ratchet-backend:postgres-locking:unneeded-concurrency-guard'] }),
]

const choice = (selected: string[], targets: string[] = []): SkillChoice => ({
  selected,
  targets,
  available: 2,
  usage: null,
})

function harness(answer: (id: string, attempt: number) => SkillChoice) {
  const store = new Map<string, string>([['cases.json', JSON.stringify(CASES)]])
  const logs: string[] = []
  const seen = new Map<string, number>()
  const select = vi.fn(async (input: { title: string }) => {
    const id = input.title.replace('Title of ', '')
    seen.set(id, (seen.get(id) ?? 0) + 1)
    return answer(id, seen.get(id) ?? 0)
  })
  const deps = {
    exec: async (command: string, args: readonly string[]) => {
      if (command === 'git') return 'abc1234\n'
      if (args[0] === 'plugin') return PLUGINS
      throw new Error(`unexpected ${command}`)
    },
    readFile: (path: string) => store.get(path) ?? '',
    writeFile: (path: string, text: string) => void store.set(path, text),
    exists: (path: string) => store.has(path),
    log: (line: string) => void logs.push(line),
    prepare: async (found: { id: string }) => {
      store.set(`/snap/${found.id}/.review/pr.md`, `# Title of ${found.id}\n\nbody`)
      return { dir: `/snap/${found.id}`, diff: DIFF, body: '' }
    },
    skills: () => [
      { name: 'rules:one', description: '' },
      { name: 'rules:two', description: '' },
    ],
    targets: () => [
      { name: 'ratchet-backend:postgres-locking:unneeded-concurrency-guard', when: 'always' },
    ],
    select,
  } as unknown as SelectionBenchDeps
  return { deps, store, logs, select }
}

const ARGS = ['--cases', 'cases.json', '--out', 'o', '--attempts', '2', '--record', 'results.json']
const recorded = (store: Map<string, string>) =>
  parseResults(store.get('results.json') ?? '', 'results.json')
const good = (id: string) =>
  id === 's1'
    ? choice(['rules:one'])
    : choice([], ['ratchet-backend:postgres-locking:unneeded-concurrency-guard'])

afterEach(() => vi.restoreAllMocks())

describe('bench-selection --record', () => {
  it('records skill hits, unwanted skills left out and targets, with no judge', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness((id, attempt) =>
      id === 's1' && attempt === 2 ? choice(['rules:one', 'rules:two']) : good(id),
    )
    await runReviewSelectionBenchCli(ARGS, h.deps)
    const { cases } = recorded(h.store)
    const skills = cases.s1?.selection?.['with-skills']
    expect(skills).toMatchObject({ attempts: 2, passed: 2, total: 2, model: 'sonnet' })
    expect(skills?.judge).toBeUndefined()
    expect(cases.s1?.['selection-unwanted']?.['with-skills']).toMatchObject({
      attempts: 2,
      passed: 1,
      total: 2,
    })
    expect(cases.t1?.['selection-targets']?.['with-skills']).toMatchObject({ passed: 2 })
    expect(cases.t1?.selection).toBeUndefined()
  })

  it('counts a missed skill as a miss and leaves an errored attempt out', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness((id, attempt) =>
      id === 's1' && attempt === 2
        ? { ...choice([]), error: 'failed' }
        : id === 's1'
          ? choice([])
          : good(id),
    )
    await runReviewSelectionBenchCli(ARGS, h.deps)
    expect(recorded(h.store).cases.s1?.selection?.['with-skills']).toMatchObject({
      attempts: 1,
      passed: 0,
      total: 1,
    })
  })

  it('replaces the counts when the same --out is recorded again', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness((id) => good(id))
    await runReviewSelectionBenchCli(ARGS, h.deps)
    await runReviewSelectionBenchCli([...ARGS, '--score-only'], h.deps)
    expect(recorded(h.store).cases.s1?.selection?.['with-skills']).toMatchObject({ attempts: 2 })
  })

  it('does not record a run on another model, nor a saved attempt with no model', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness((id) => good(id))
    await runReviewSelectionBenchCli([...ARGS, '--model', 'haiku'], h.deps)
    expect(h.store.has('results.json')).toBe(false)
    expect(h.logs).toContain(
      'record: skipped selection, an experiment (model haiku) that is not comparable',
    )
    h.store.set('o/raw/s1/1.json', JSON.stringify(choice(['rules:one'])))
    h.store.set('o/raw/s1/2.json', JSON.stringify(choice(['rules:one'])))
    h.store.set('o/raw/t1/1.json', JSON.stringify(choice([])))
    h.store.set('o/raw/t1/2.json', JSON.stringify(choice([])))
    await runReviewSelectionBenchCli([...ARGS, '--score-only'], h.deps)
    expect(h.store.has('results.json')).toBe(false)
    expect(h.logs).toContain('record: skipped selection, the saved results do not record model')
  })

  it('does not record a case whose attempts ran on different models', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness((id) => good(id))
    await runReviewSelectionBenchCli(ARGS, h.deps)
    h.store.set('o/raw/s1/1.json', JSON.stringify({ ...good('s1'), model: 'haiku' }))
    h.store.set('o/raw/t1/1.json', JSON.stringify(good('t1')))
    await runReviewSelectionBenchCli([...ARGS, '--score-only', '--case', 's1'], h.deps)
    expect(h.logs).toContain(
      'record: skipped selection, an experiment (model haiku and sonnet) that is not comparable',
    )
    h.store.set('o/raw/s1/1.json', JSON.stringify({ ...good('s1'), model: 'sonnet' }))
    h.store.set('o/raw/s1/2.json', JSON.stringify(good('s1')))
    await runReviewSelectionBenchCli([...ARGS, '--score-only', '--case', 's1'], h.deps)
    expect(h.logs).toContain(
      'record: skipped selection, an experiment (model sonnet and unrecorded) that is not comparable',
    )
  })

  it('stops on a malformed results file before any model call', async () => {
    const h = harness((id) => good(id))
    h.store.set('results.json', '{"version": 2}')
    await expect(runReviewSelectionBenchCli(ARGS, h.deps)).rejects.toThrow('results.json: version')
    expect(h.select).not.toHaveBeenCalled()
  })
})
