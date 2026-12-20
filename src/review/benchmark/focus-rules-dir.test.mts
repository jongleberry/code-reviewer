import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FOCUS_PILLAR } from '../focus.mts'
import type { FocusRun } from '../run/focus-run.mts'
import { SHIPPED_RUN_MD } from '../run/shipped-run-text.mts'
import { runReviewFocusBenchCli, type FocusBenchDeps } from './focus-cli.mts'

const CASE = {
  id: 'f1',
  repo: 'acme/widgets',
  pr: 1,
  title: 'f1',
  baseSha: 'a'.repeat(40),
  headSha: 'b'.repeat(40),
  kind: 'negative',
  expected: [],
  focus: [{ point: 'check x', expectedStatus: 'holds', reason: 'r' }],
}
const PLUGINS = JSON.stringify([
  { id: 'ratchet-workflows@m', version: '1', enabled: true, scope: 'user', installPath: '/p' },
  { id: 'other@m', version: '1', enabled: true, scope: 'user', installPath: '/p/other' },
])
const BASE = ['--cases', 'cases.json', '--out', 'o', '--prompts', '/prompts']

const okRun = (): FocusRun => ({
  result: {
    pillar: FOCUS_PILLAR,
    model: 'sonnet',
    findings: [],
    skills: [],
    failedAttempts: [],
    usage: null,
  },
  answers: [{ point: 'p', status: 'holds', basis: 'Verified.', path: 'a.ts' }],
  calls: [],
})

function harness() {
  const store = new Map<string, string>([
    ['/prompts/pillars/_contract.md', '# Contract'],
    ['/prompts/pillars/_run.md', SHIPPED_RUN_MD],
    ['cases.json', JSON.stringify([CASE])],
  ])
  const logs: string[] = []
  const ran: unknown[] = []
  const deps: FocusBenchDeps = {
    exec: async (command, args) => {
      if (command === 'claude' && args[0] === 'plugin') return PLUGINS
      throw new Error(`unexpected ${command}`)
    },
    readFile: (path) => store.get(path) as string,
    writeFile: (path, text) => void store.set(path, text),
    exists: (path) => store.has(path),
    log: (line) => void logs.push(line),
    prepare: async () => ({ dir: '/unused', diff: '', body: '' }),
    stageRules: async () => 'none',
    prepareFocus: async () => ({
      tree: '/tree',
      out: '/run',
      baseSha: 'a'.repeat(40),
      headSha: 'b'.repeat(40),
      hasRules: false,
    }),
    runFocus: async (input) => {
      ran.push(input)
      return okRun()
    },
  }
  return { deps, store, logs, ran }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('runReviewFocusBenchCli --rules-dir', () => {
  const rulesDir = join(import.meta.dirname, 'fixtures', 'rules-dir')
  const pluginDir = join(rulesDir, 'plugins', 'ratchet-code')

  it('runs the step with the override plugins and labels the result and summary', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness()
    await runReviewFocusBenchCli([...BASE, '--rules-dir', rulesDir], h.deps)
    expect(h.ran[0]).toMatchObject({
      pluginDirs: [pluginDir],
      settings: { enabledPlugins: { 'ratchet-workflows@m': false, 'other@m': false } },
    })
    expect(JSON.parse(h.store.get('o/raw/f1.json') as string)).toMatchObject({ rulesDir })
    expect(h.store.get('o/summary.md')).toContain(`the rule skills came from ${rulesDir}`)
    expect(JSON.parse(h.store.get('o/summary.json') as string)).toMatchObject({
      rulesDir,
      override: true,
    })
  })

  it('refuses --record, and never records the saved results of an override run', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness()
    await expect(
      runReviewFocusBenchCli([...BASE, '--rules-dir', rulesDir, '--record', 'r.json'], h.deps),
    ).rejects.toThrow('cannot be combined with --record')
    await runReviewFocusBenchCli([...BASE, '--rules-dir', rulesDir], h.deps)
    await runReviewFocusBenchCli([...BASE, '--score-only', '--record', 'r.json'], h.deps)
    expect(h.logs.some((line) => line.includes('an experiment (rules-dir)'))).toBe(true)
  })

  it('refuses to score saved results from different rule sources', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness()
    h.store.set('cases.json', JSON.stringify([CASE, { ...CASE, id: 'f2' }]))
    await runReviewFocusBenchCli([...BASE, '--case', 'f1', '--rules-dir', rulesDir], h.deps)
    await runReviewFocusBenchCli([...BASE, '--case', 'f2'], h.deps)
    await expect(runReviewFocusBenchCli([...BASE, '--score-only'], h.deps)).rejects.toThrow(
      'different rule sources',
    )
  })

  it('runs one case that needs no missing check, whatever another case names', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness()
    const other = {
      ...CASE,
      id: 'f2',
      focus: [{ target: 'ratchet-backend:x:missing', expectedStatus: 'holds', reason: 'r' }],
    }
    h.store.set('cases.json', JSON.stringify([CASE, other]))
    await runReviewFocusBenchCli([...BASE, '--case', 'f1', '--rules-dir', rulesDir], h.deps)
    expect(h.ran).toHaveLength(1)
    await expect(
      runReviewFocusBenchCli([...BASE, '--case', 'f2', '--rules-dir', rulesDir], h.deps),
    ).rejects.toThrow('unknown target')
  })
})
