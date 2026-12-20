import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { digestCommand, lockedOutcomes, outcomesCommand } from './command.mts'
import { runningFile } from './lock.mts'
import { MAX_PULLS } from './collect.mts'
import { fakeGh, io, posted, review, seeded, thread } from './github-fake-io.mts'
import { readOutcomes } from './store.mts'

const pull = {
  reviews: [review(100)],
  threads: [thread({ id: 1 }), thread({ id: 2, resolved: true })],
}

describe('outcomesCommand', () => {
  it('summarises counts, stores the rows, and is idempotent when run again', async () => {
    const tracker = seeded()
    const gh = fakeGh({ 7: pull })
    const first = await outcomesCommand({ repo: ['acme/widgets'] }, tracker, io({}, gh))
    expect(first.summary).toEqual({
      pulls: 1,
      findings: 2,
      stored: 2,
      notChecked: 0,
      behind: 0,
      settled: 0,
      unread: [],
      warnings: [],
      promoted: 0,
      archived: 0,
      byOutcome: {
        fixed: 1,
        disputed: 0,
        dismissed: 0,
        open: 1,
        ignored: 0,
        resolved: 0,
        rejected: 0,
      },
    })
    const second = await outcomesCommand(
      { repo: ['acme/widgets'] },
      tracker,
      io({}, fakeGh({ 7: { ...pull, state: 'MERGED' } })),
    )
    expect(second.summary).toMatchObject({ findings: 2, stored: 2 })
    expect(
      readOutcomes(tracker)
        .map((row) => row.outcome)
        .sort(),
    ).toEqual(['fixed', 'ignored'])
  })

  it('settles the branch notes of a merged pull request, and reads it again when that fails', async () => {
    const tracker = seeded()
    const merged = { ...pull, state: 'MERGED', branch: { name: 'topic', merge: 'deadbeef' } }
    const note = {
      id: 'n1',
      version: 1,
      repository: 'acme/widgets',
      paths: ['/a.ts'],
      title: 't',
      description: 'd',
      markdown: 'm',
      source: {
        harness: 'h',
        model: 'm',
        sessionId: 's',
        pr: 7,
        evidence: 'https://github.com/acme/widgets/pull/7/commits/abc1234',
      },
    }
    const promote = vi
      .fn()
      .mockRejectedValueOnce(new Error('HTTP 503'))
      .mockResolvedValue(undefined)
    const learnings = () =>
      ({ branchNotes: async () => ({ notes: [note], truncated: false }), promote }) as never
    const first = await outcomesCommand(
      { repo: ['acme/widgets'] },
      tracker,
      io({ learnings }, fakeGh({ 7: merged })),
    )
    expect(first.messages.join('\n')).toContain('acme/widgets#7: branch notes not settled')
    const retry = await outcomesCommand(
      { repo: ['acme/widgets'] },
      tracker,
      io({ learnings }, fakeGh({ 7: merged })),
    )
    expect(retry.summary).toMatchObject({ settled: 0, promoted: 1 })
    const done = await outcomesCommand(
      { repo: ['acme/widgets'] },
      tracker,
      io({ learnings }, fakeGh({ 7: merged })),
    )
    expect(done.summary).toMatchObject({ settled: 1, promoted: 0 })
  })

  it('takes --owner, --pr and --since', async () => {
    const result = await outcomesCommand(
      { owner: 'acme', pr: '7', since: '5' },
      seeded(),
      io({}, fakeGh({ 7: pull })),
    )
    expect(result.summary).toMatchObject({ pulls: 1 })
  })

  it('says how many pull requests were not checked', async () => {
    const rows = Array.from({ length: MAX_PULLS + 2 }, (_, index) => posted({ pr: index + 1 }))
    const all = Object.fromEntries(rows.map((row) => [row.pr, pull]))
    const { messages } = await outcomesCommand(
      { repo: ['acme/widgets'] },
      seeded(...rows),
      io({}, fakeGh(all)),
    )
    expect(messages).toEqual([`2 more pull requests not checked (at most ${MAX_PULLS} per run).`])
  })

  it('fails fast on missing scope or a bad number', async () => {
    await expect(outcomesCommand({}, seeded(), io())).rejects.toThrow(
      'outcomes needs --repo or --owner.',
    )
    await expect(outcomesCommand({ repo: ['a/b'], pr: 'x' }, seeded(), io())).rejects.toThrow(
      '--pr must be a positive integer.',
    )
    await expect(outcomesCommand({ repo: ['a/b'], since: '0' }, seeded(), io())).rejects.toThrow(
      '--since must be a positive integer.',
    )
  })
})

describe('digestCommand', () => {
  it('defaults the day to today and the directory to the state directory', () => {
    const tracker = seeded()
    const { path } = digestCommand({}, tracker)
    expect(path).toBe(join(tracker.dir, 'outcomes-2026-06-10.md'))
    expect(readFileSync(path, 'utf8')).toContain('0 findings recorded')
  })

  it('takes --day and --out', () => {
    const tracker = seeded()
    const out = join(tracker.dir, 'elsewhere')
    expect(digestCommand({ day: '2026-01-02', out }, tracker).path).toBe(
      join(out, 'outcomes-2026-01-02.md'),
    )
  })
})

describe('lockedOutcomes', () => {
  const scope = { repo: ['acme/widgets'] }
  const startedAt = '2026-06-10T11:55:00.000Z'

  it('stores the rows holding the marker, and leaves none behind', async () => {
    const tracker = seeded()
    const { summary } = await lockedOutcomes(scope, tracker, io({}, fakeGh({ 7: pull })), {})
    expect(summary).toMatchObject({ stored: 2 })
    expect(existsSync(runningFile(tracker.dir))).toBe(false)
  })

  it('stops before any work when a sweep is running, and says when it started', async () => {
    const tracker = seeded()
    mkdirSync(tracker.dir, { recursive: true })
    writeFileSync(runningFile(tracker.dir), JSON.stringify({ startedAt, pid: 1, token: 'sweep' }))
    const gh = fakeGh({ 7: pull })
    await expect(lockedOutcomes(scope, tracker, io({}, gh), {})).rejects.toThrow(
      `started ${startedAt}`,
    )
    expect(readOutcomes(tracker)).toEqual([])
    expect(gh.run).not.toHaveBeenCalled()
  })

  it("runs as a sweep's child, with the marker's token, without taking or clearing it", async () => {
    const tracker = seeded()
    mkdirSync(tracker.dir, { recursive: true })
    const text = JSON.stringify({ startedAt, pid: 1, token: 'sweep' })
    writeFileSync(runningFile(tracker.dir), text)
    const env = { CODE_REVIEWER_SWEEP_TOKEN: 'sweep' }
    await lockedOutcomes(scope, tracker, io({}, fakeGh({ 7: pull })), env)
    expect(readOutcomes(tracker)).toHaveLength(2)
    expect(readFileSync(runningFile(tracker.dir), 'utf8')).toBe(text)
  })
})
