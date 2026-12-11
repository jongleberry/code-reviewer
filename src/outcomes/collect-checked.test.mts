import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { appendRow } from '../tracker/store.mts'
import { CHECKED_FILE, readChecked, saveChecked } from './checked.mts'
import { collectOutcomes, MAX_PULLS, type CollectOptions } from './collect.mts'
import { outcomesCommand } from './command.mts'
import { fakeGh, io, NOW, posted, review, seeded } from './github-fake-io.mts'

const OPTIONS: CollectOptions = {
  repos: ['acme/widgets'],
  owner: undefined,
  pr: undefined,
  sinceDays: 30,
}
const pull = { reviews: [review(100)], threads: [] }
const reads = (gh: ReturnType<typeof fakeGh>) =>
  gh.calls.filter((args) => args.some((arg) => arg.includes('reviews('))).length

describe('outcomes-checked.json', () => {
  it('skips a pull request merged at its last read until a review is posted after it', async () => {
    const tracker = seeded()
    const merged = { ...pull, state: 'MERGED' }
    await outcomesCommand({ repo: ['acme/widgets'] }, tracker, io({}, fakeGh({ 7: merged })))
    expect(readChecked(tracker).get('acme/widgets#7')).toEqual({
      at: NOW.toISOString(),
      state: 'MERGED',
    })
    const again = fakeGh({ 7: merged })
    const second = await outcomesCommand({ repo: ['acme/widgets'] }, tracker, io({}, again))
    expect(second.summary).toMatchObject({ pulls: 0, settled: 1, notChecked: 0 })
    expect(reads(again)).toBe(0)
    // A review posted after that read (a reopened pull request) makes it worth reading again.
    appendRow(tracker, posted({ reviewId: 101, postedAt: '2026-06-10T13:00:00.000Z' }))
    const reopened = fakeGh({ 7: { reviews: [review(100), review(101)], threads: [] } })
    const third = await outcomesCommand({ repo: ['acme/widgets'] }, tracker, io({}, reopened))
    expect(third.summary).toMatchObject({ pulls: 1, settled: 0 })
  })

  it('reads an open pull request again on every run', async () => {
    const tracker = seeded()
    await outcomesCommand({ repo: ['acme/widgets'] }, tracker, io({}, fakeGh({ 7: pull })))
    const again = fakeGh({ 7: pull })
    const second = await outcomesCommand({ repo: ['acme/widgets'] }, tracker, io({}, again))
    expect(second.summary).toMatchObject({ pulls: 1, settled: 0 })
  })

  it('reads never-read pull requests first, then the longest since a read, past the cap', async () => {
    const rows = Array.from({ length: MAX_PULLS + 2 }, (_, index) =>
      posted({ pr: index + 1, postedAt: new Date(Date.UTC(2026, 5, 1, 0, index)).toISOString() }),
    )
    const tracker = seeded(...rows)
    // Every pull request but the two oldest was read yesterday; the next run reaches those two.
    const yesterday = { at: '2026-06-09T12:00:00.000Z', state: 'OPEN' }
    saveChecked(tracker, new Map(rows.slice(2).map((row) => [`acme/widgets#${row.pr}`, yesterday])))
    const all = Object.fromEntries(rows.map((row) => [row.pr, pull]))
    const found = await collectOutcomes(OPTIONS, tracker, io({}, fakeGh(all)))
    expect(found.notChecked).toBe(2)
    expect(found.checked.has('acme/widgets#1')).toBe(true)
    expect(found.checked.has('acme/widgets#2')).toBe(true)
  })

  it('reads a missing, unreadable or malformed file as no reads', () => {
    const tracker = seeded()
    expect(readChecked(tracker).size).toBe(0)
    tracker.write(join(tracker.dir, CHECKED_FILE), '{not json')
    expect(readChecked(tracker).size).toBe(0)
    tracker.write(
      join(tracker.dir, CHECKED_FILE),
      '{"a#1": {"at": 1}, "b#2": {"at": "x", "state": "OPEN"}}',
    )
    expect([...readChecked(tracker).keys()]).toEqual(['b#2'])
    saveChecked(tracker, new Map())
    expect([...readChecked(tracker).keys()]).toEqual(['b#2'])
  })
})
