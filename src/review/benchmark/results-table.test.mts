import { describe, expect, it, vi } from 'vitest'

import { runResultsCli } from './results-cli.mts'
import { EMPTY_RECORD, mergeRuns, serializeResults, type RecordedRun } from './results-record.mts'
import { renderResultsTable } from './results-table.mts'

const run = (over: Partial<RecordedRun>): RecordedRun => ({
  step: 'design',
  arm: 'with-skills',
  out: 'o',
  date: '2026-12-04',
  commit: 'abc1234',
  model: 'sonnet',
  rows: [],
  ...over,
})

const row = (caseId: string, passed: number, total: number) => ({
  caseId,
  attempts: 3,
  passed,
  total,
})

const record = mergeRuns(EMPTY_RECORD, [
  run({ rows: [row('top', 3, 3), row('gap', 3, 3), row('old', 1, 3)] }),
  run({ arm: 'no-rules', rows: [row('top', 3, 3), row('gap', 0, 3)] }),
  run({ date: '2026-11-16', commit: '1111111', step: 'verifier', rows: [row('old', 2, 3)] }),
])

describe('renderResultsTable', () => {
  it('shows both arms with date and commit, and marks ceiling and stale rows', () => {
    expect(renderResultsTable(record, '2026-12-01')).toBe(
      [
        '| Case | Step | with-skills | no-rules | Notes |',
        '| --- | --- | --- | --- | --- |',
        '| gap | design | 3/3 in 3 attempts, 2026-12-04 abc1234 | 0/3 in 3 attempts, 2026-12-04 abc1234 |  |',
        '| old | design | 1/3 in 3 attempts, 2026-12-04 abc1234 | - |  |',
        '| old | verifier | 2/3 in 3 attempts, 2026-11-16 1111111 | - | stale |',
        '| top | design | 3/3 in 3 attempts, 2026-12-04 abc1234 | 3/3 in 3 attempts, 2026-12-04 abc1234 | ceiling |',
      ].join('\n'),
    )
  })

  it('marks nothing stale without a date, and says when the record is empty', () => {
    expect(renderResultsTable(record)).not.toContain('stale')
    expect(renderResultsTable(EMPTY_RECORD)).toBe('No results recorded.')
  })

  it('adds a column for another arm after the two compared arms', () => {
    const extra = mergeRuns(record, [run({ arm: 'with-skills-select', rows: [row('top', 2, 3)] })])
    const [header] = renderResultsTable(extra).split('\n')
    expect(header).toBe('| Case | Step | with-skills | no-rules | with-skills-select | Notes |')
  })

  it('does not mark a ceiling when a verdict tally failed', () => {
    const passes = (verdict: { passed: number; total: number }) => ({
      caseId: 'v',
      attempts: 1,
      passed: 1,
      total: 1,
      verdict,
    })
    const mixed = mergeRuns(EMPTY_RECORD, [
      run({ rows: [passes({ passed: 1, total: 1 })] }),
      run({ arm: 'no-rules', rows: [passes({ passed: 0, total: 1 })] }),
    ])
    expect(renderResultsTable(mixed)).not.toContain('ceiling')
  })

  it('shows the verdict passes and a single attempt', () => {
    const single = mergeRuns(EMPTY_RECORD, [
      run({
        rows: [{ caseId: 'v', attempts: 1, passed: 1, total: 1, verdict: { passed: 0, total: 1 } }],
      }),
    ])
    expect(renderResultsTable(single)).toContain(
      '1/1 in 1 attempt, verdict 0/1, 2026-12-04 abc1234',
    )
  })

  it('shows the summary claims apart from the finding count, and no ceiling when they failed', () => {
    const counts = (summary: { passed: number; total: number }) => ({
      caseId: 's',
      attempts: 1,
      passed: 1,
      total: 1,
      summary,
    })
    const mixed = mergeRuns(EMPTY_RECORD, [
      run({ rows: [counts({ passed: 1, total: 1 })] }),
      run({ arm: 'no-rules', rows: [counts({ passed: 0, total: 1 })] }),
    ])
    const table = renderResultsTable(mixed)
    expect(table).toContain('1/1 in 1 attempt, summary 0/1, 2026-12-04 abc1234')
    expect(table).not.toContain('ceiling')
  })
})

describe('the new side grades', () => {
  it('renders each tally and blocks the ceiling when one failed', () => {
    const counts = (threads: number) => ({
      caseId: 't',
      attempts: 1,
      passed: 1,
      total: 1,
      threads: { passed: threads, total: 3 },
      suggestion: { passed: 1, total: 1 },
      forbiddenFix: { passed: 1, total: 1 },
      requiredFix: { passed: 1, total: 1 },
    })
    const table = renderResultsTable(
      mergeRuns(EMPTY_RECORD, [
        run({ rows: [counts(3)] }),
        run({ arm: 'no-rules', rows: [counts(1)] }),
      ]),
    )
    expect(table).toContain(
      '1/1 in 1 attempt, threads 1/3, suggestion 1/1, forbiddenFix 1/1, requiredFix 1/1, 2026-12-04 abc1234',
    )
    expect(table).not.toContain('ceiling')
  })
})

describe('runResultsCli', () => {
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  const deps = (text: string | undefined) => ({
    exists: () => text !== undefined,
    readFile: () => text ?? '',
  })

  it('prints the table', async () => {
    await expect(
      runResultsCli(
        ['--results', 'r.json', '--older-than', '2026-12-01'],
        deps(serializeResults(record)),
      ),
    ).resolves.toBe(0)
    expect(write.mock.calls.at(-1)?.[0]).toContain('| top | design |')
  })

  it('stops on a missing flag, a bad date, a missing file or a malformed file', async () => {
    await expect(runResultsCli([], deps('{}'))).rejects.toThrow('needs --results')
    for (const date of ['2026-13-01', '2026-02-30'])
      await expect(
        runResultsCli(['--results', 'r.json', '--older-than', date], deps('{}')),
      ).rejects.toThrow('--older-than')
    await expect(
      runResultsCli(['--results', 'r.json', '--older-than', 'soon'], deps('{}')),
    ).rejects.toThrow('--older-than')
    await expect(runResultsCli(['--results', 'r.json'], deps(undefined))).rejects.toThrow(
      'r.json: no such',
    )
    await expect(runResultsCli(['--results', 'r.json'], deps('{}'))).rejects.toThrow(
      'r.json: version',
    )
  })
})
