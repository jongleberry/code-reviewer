import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { BenchDeps } from './cli.mts'
import { runRepliesBenchCli } from './replies-cli.mts'
import { parseResults } from './results-record.mts'

const casesFile = fileURLToPath(new URL('../../../benchmarks/review/replies.json', import.meta.url))
const CASE = 'replies-pushback-without-evidence'

/** The answer the case expects (`open`), or a wrong one (`settled`). */
const answer = (outcome: string) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.01,
    num_turns: 1,
    structured_output: { judgments: [{ thread: CASE, outcome, why: 'Because.' }] },
  })

function harness(outcome: string) {
  const store = new Map<string, string>([['cases.json', readFileSync(casesFile, 'utf8')]])
  const logs: string[] = []
  const exec = vi.fn(async (command: string) => (command === 'git' ? 'abc1234\n' : answer(outcome)))
  const bench = {
    exec,
    readFile: (path: string) => store.get(path) ?? '',
    writeFile: (path: string, text: string) => void store.set(path, text),
    exists: (path: string) => store.has(path),
    log: (line: string) => void logs.push(line),
    prepare: vi.fn(),
  } as unknown as BenchDeps
  return { bench, store, logs, exec }
}

const ARGS = ['--cases', 'cases.json', '--out', 'o', '--case', CASE, '--record', 'results.json']
const recorded = (store: Map<string, string>) =>
  parseResults(store.get('results.json') ?? '', 'results.json')

afterEach(() => vi.restoreAllMocks())

describe('bench-replies --record', () => {
  it('records the attempts that passed of the attempts made, with no judge', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness('open')
    await runRepliesBenchCli([...ARGS, '--attempts', '2'], h.bench)
    const entry = recorded(h.store).cases[CASE]?.replies?.['with-skills']
    expect(entry).toMatchObject({
      attempts: 2,
      passed: 2,
      total: 2,
      model: 'sonnet',
      commit: 'abc1234',
    })
    expect(entry?.judge).toBeUndefined()
  })

  it('counts a wrong outcome as a miss', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness('settled')
    await runRepliesBenchCli(ARGS, h.bench)
    expect(recorded(h.store).cases[CASE]?.replies?.['with-skills']).toMatchObject({
      passed: 0,
      total: 1,
    })
  })

  it('replaces the counts when the same --out is recorded again', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness('open')
    await runRepliesBenchCli(ARGS, h.bench)
    await runRepliesBenchCli(ARGS, h.bench)
    expect(recorded(h.store).cases[CASE]?.replies?.['with-skills']).toMatchObject({ attempts: 1 })
  })

  it('does not record a run on another model', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness('open')
    await runRepliesBenchCli([...ARGS, '--model', 'haiku'], h.bench)
    expect(h.store.has('results.json')).toBe(false)
    expect(h.logs).toContain(
      'record: skipped replies, an experiment (model haiku) that is not comparable',
    )
  })

  it('records a finished run from its saved summary with --record-only and no model call', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness('open')
    await runRepliesBenchCli(
      ARGS.filter((arg) => arg !== '--record' && arg !== 'results.json'),
      h.bench,
    )
    const models = () => h.exec.mock.calls.filter(([command]) => command !== 'git').length
    const calls = models()
    await runRepliesBenchCli(['--out', 'o', '--record', 'results.json', '--record-only'], h.bench)
    expect(models()).toBe(calls)
    const entry = recorded(h.store).cases[CASE]?.replies?.['with-skills']
    expect(entry).toMatchObject({ attempts: 1, passed: 1, total: 1, model: 'sonnet' })
  })

  it('records only the --case it names with --record-only, as a live --record run does', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness('open')
    await runRepliesBenchCli(['--cases', 'cases.json', '--out', 'o'], h.bench)
    const summary = JSON.parse(h.store.get('o/summary.json') as string)
    summary.scores.push({ ...summary.scores[0], id: 'other', caseId: 'other' })
    h.store.set('o/summary.json', JSON.stringify(summary))
    const record = ['--out', 'o', '--record', 'results.json', '--record-only']
    await runRepliesBenchCli([...record, '--case', CASE], h.bench)
    expect(Object.keys(recorded(h.store).cases)).toEqual([CASE])
    await expect(runRepliesBenchCli([...record, '--case', 'nope'], h.bench)).rejects.toThrow(
      'no case nope',
    )
  })

  it('refuses a flag that cannot apply to --record-only', async () => {
    const h = harness('open')
    const record = ['--out', 'o', '--record', 'results.json', '--record-only']
    for (const flag of [
      ['--cases', 'c'],
      ['--prompts', 'p'],
      ['--model', 'm'],
      ['--attempts', '2'],
    ])
      await expect(runRepliesBenchCli([...record, ...flag], h.bench)).rejects.toThrow(
        `${flag[0]} does not apply to --record-only`,
      )
  })

  it('needs --record and a saved summary for --record-only', async () => {
    const h = harness('open')
    await expect(runRepliesBenchCli(['--out', 'o', '--record-only'], h.bench)).rejects.toThrow(
      '--record-only needs --record and --out',
    )
    await expect(
      runRepliesBenchCli(['--out', 'o', '--record', 'results.json', '--record-only'], h.bench),
    ).rejects.toThrow('no saved summary')
  })

  it('stops on a malformed results file before any model call', async () => {
    const h = harness('open')
    h.store.set('results.json', '{"version": 2}')
    await expect(runRepliesBenchCli(ARGS, h.bench)).rejects.toThrow('results.json: version')
    expect(h.exec).not.toHaveBeenCalled()
  })
})
