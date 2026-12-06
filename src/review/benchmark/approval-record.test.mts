import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { runApprovalBenchCli } from './approval-cli.mts'
import { CLAIM, FALSE_FINDING, ask, harness } from './approval-fake.mts'
import { parseResults } from './results-record.mts'

const PROMPTS = mkdtempSync(join(tmpdir(), 'approval-prompts-'))
writeFileSync(join(PROMPTS, 'refute.md'), '# OLD REFUTE')

const BASE = ['--cases', 'cases.json', '--out', 'o', '--prompts', PROMPTS, '--jobs', '1']

afterEach(() => vi.restoreAllMocks())

describe('bench-approval-check --record', () => {
  const CACHE = {
    pillar: 'correctness',
    severity: 'high',
    title: 'Cache outlives a delete',
    body: 'B',
  }
  const BOTH = () => ask({ summary: 'Found it.', findings: [FALSE_FINDING, CACHE] })
  const RECORD = [...BASE, '--case', 'ac', '--case', 'exp', '--attempts', '2', '--record', 'r.json']
  const recorded = (store: Map<string, string>) => parseResults(store.get('r.json') ?? '', 'r.json')

  it('records the unwanted and the expected result under distinct steps, with the judge', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH)
    await runApprovalBenchCli(RECORD, h.deps)
    const { cases } = recorded(h.store)
    expect(cases.ac?.['approval-check']?.['with-skills']).toMatchObject({
      attempts: 2,
      passed: 0,
      total: 2,
      model: 'sonnet',
      judge: 'opus',
      commit: 'abc1234',
    })
    expect(cases.ac?.['approval-check-found']).toBeUndefined()
    expect(cases.exp?.['approval-check-found']?.['with-skills']).toMatchObject({
      passed: 2,
      total: 2,
    })
    expect(cases.exp?.['approval-check']).toBeUndefined()
  })

  it('counts a finding that matches no unwanted claim as a pass', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const unrelated = { pillar: 'rules', severity: 'low', title: 'Unrelated nit', body: 'B' }
    const h = harness(() => ask({ summary: 'ok', findings: [unrelated] }))
    await runApprovalBenchCli(RECORD, h.deps)
    expect(recorded(h.store).cases.ac?.['approval-check']?.['with-skills']).toMatchObject({
      passed: 2,
      total: 2,
    })
  })

  it('takes the arm from the saved attempts, and replaces the counts of the same --out', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH)
    await runApprovalBenchCli([...RECORD, '--no-rules'], h.deps)
    expect(recorded(h.store).cases.ac?.['approval-check']?.['no-rules']).toMatchObject({
      attempts: 2,
    })
    await runApprovalBenchCli([...RECORD, '--no-rules', '--score-only'], h.deps)
    await runApprovalBenchCli([...RECORD, '--score-only'], h.deps)
    const arms = recorded(h.store).cases.ac?.['approval-check']
    expect(Object.keys(arms ?? {})).toEqual(['no-rules'])
    expect(arms?.['no-rules']).toMatchObject({ attempts: 2 })
  })

  it('does not record a run on another model', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH)
    await runApprovalBenchCli([...RECORD, '--model', 'haiku'], h.deps)
    expect(h.store.has('r.json')).toBe(false)
    expect(h.logs).toContain(
      'record: skipped approval-check, an experiment (model haiku) that is not comparable',
    )
  })

  it('leaves out attempts that were not judged and attempts saved without a model', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH, { judge: true })
    await runApprovalBenchCli(RECORD, h.deps)
    expect(h.store.has('r.json')).toBe(false)
    expect(h.logs).toContain('record: nothing measured, r.json unchanged')
    const ok = harness(BOTH)
    await runApprovalBenchCli(RECORD, ok.deps)
    for (const at of [1, 2]) {
      const raw = JSON.parse(ok.store.get(`o/raw/ac/${at}.json`) as string)
      delete raw.model
      delete raw.noRules
      ok.store.set(`o/raw/ac/${at}.json`, JSON.stringify(raw))
    }
    ok.store.delete('r.json')
    await runApprovalBenchCli([...RECORD, '--score-only'], ok.deps)
    expect(ok.logs).toContain(
      'record: skipped approval-check, the saved results do not record model and noRules',
    )
    expect(recorded(ok.store).cases.exp?.['approval-check-found']).toBeDefined()
  })

  it('does not record a case whose attempts mix models', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH)
    await runApprovalBenchCli(RECORD, h.deps)
    const raw = JSON.parse(h.store.get('o/raw/exp/1.json') as string)
    h.store.set('o/raw/exp/1.json', JSON.stringify({ ...raw, model: 'haiku' }))
    h.store.delete('r.json')
    await runApprovalBenchCli([...RECORD, '--score-only'], h.deps)
    expect(h.logs).toContain('record: skipped exp, its saved attempts mix models, arms or judges')
    expect(recorded(h.store).cases.exp).toBeUndefined()
    expect(recorded(h.store).cases.ac).toBeDefined()
  })

  it('does not count an attempt judged before the case gained an unwanted claim', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH)
    await runApprovalBenchCli(RECORD, h.deps)
    const cases = JSON.parse(h.store.get('cases.json') as string)
    const exp = cases.find((item: { id: string }) => item.id === 'exp')
    exp.approvalCheck.unwanted = [{ claim: CLAIM }]
    h.store.set('cases.json', JSON.stringify(cases))
    h.store.delete('r.json')
    await runApprovalBenchCli([...RECORD, '--score-only'], h.deps)
    expect(recorded(h.store).cases.exp).toBeUndefined()
  })

  it('does not score an attempt that ran from another starting review under --score-only', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH)
    await runApprovalBenchCli(RECORD, h.deps)
    const cases = JSON.parse(h.store.get('cases.json') as string)
    const exp = cases.find((item: { id: string }) => item.id === 'exp')
    exp.approvalCheck.summary = 'A different review to start from.'
    h.store.set('cases.json', JSON.stringify(cases))
    h.store.delete('r.json')
    await runApprovalBenchCli([...RECORD, '--score-only'], h.deps)
    expect(recorded(h.store).cases.exp).toBeUndefined()
    expect(recorded(h.store).cases.ac).toBeDefined()
    expect(h.store.get('o/summary.md')).toMatch(/\| exp \|[^\n]*\| 2 \|/u)
  })

  it('does not count an attempt judged for another claim of the same count', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH)
    await runApprovalBenchCli(RECORD, h.deps)
    const cases = JSON.parse(h.store.get('cases.json') as string)
    const exp = cases.find((item: { id: string }) => item.id === 'exp')
    exp.expected[0].claim = 'The cache is never invalidated on update.'
    h.store.set('cases.json', JSON.stringify(cases))
    h.store.delete('r.json')
    await runApprovalBenchCli([...RECORD, '--score-only'], h.deps)
    expect(recorded(h.store).cases.exp).toBeUndefined()
    expect(recorded(h.store).cases.ac).toBeDefined()
  })

  describe('an attempt saved before the model and arm were recorded', () => {
    const legacy = async (h: ReturnType<typeof harness>) => {
      await runApprovalBenchCli(
        RECORD.filter((arg) => arg !== '--record' && arg !== 'r.json'),
        h.deps,
      )
      for (const item of ['ac', 'exp']) {
        for (const at of [1, 2]) {
          const raw = JSON.parse(h.store.get(`o/raw/${item}/${at}.json`) as string)
          delete raw.model
          delete raw.noRules
          h.store.set(`o/raw/${item}/${at}.json`, JSON.stringify(raw))
        }
      }
    }

    it('is reused without --record, as before', async () => {
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
      const h = harness(BOTH)
      await legacy(h)
      const calls = h.calls.length
      await runApprovalBenchCli(RECORD.slice(0, -2), h.deps)
      expect(h.calls).toHaveLength(calls)
    })

    it('runs again with --record, so the saved attempt records this run', async () => {
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
      const h = harness(BOTH)
      await legacy(h)
      const calls = h.calls.length
      await runApprovalBenchCli(RECORD, h.deps)
      expect(h.calls.length).toBeGreaterThan(calls)
      expect(JSON.parse(h.store.get('o/raw/ac/1.json') as string)).toMatchObject({
        model: 'sonnet',
        noRules: false,
      })
      expect(recorded(h.store).cases.ac?.['approval-check']?.['with-skills']).toMatchObject({
        attempts: 2,
      })
    })

    it('runs once: a second --record run reuses the attempts the first recorded', async () => {
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
      const h = harness(BOTH)
      await runApprovalBenchCli(RECORD, h.deps)
      const calls = h.calls.length
      await runApprovalBenchCli(RECORD, h.deps)
      expect(h.calls).toHaveLength(calls)
    })
  })

  it('stops on a malformed results file before any model call', async () => {
    const h = harness(BOTH)
    h.store.set('r.json', '{"version": 2}')
    await expect(runApprovalBenchCli(RECORD, h.deps)).rejects.toThrow('r.json: version')
    expect(h.calls).toEqual([])
  })
})
