import { describe, expect, it } from 'vitest'

import { reviewedBase, unpostedReview } from './earlier-lookup.mts'
import {
  EARLIER_HEAD,
  FINDING,
  QUESTION,
  RUN_DIR,
  memoryTracker,
  row,
  savedRun,
} from './earlier-fake-io.mts'

const NEW_HEAD = 'a'.repeat(40)
const AT = { repo: 'o/r', pr: 7, headSha: NEW_HEAD, out: '/state/runs/o/r/7-aaaaaaaaaaaa' }

describe('unpostedReview', () => {
  it('reads the review of a run whose head moved before the post, findings and questions whole', () => {
    expect(unpostedReview(memoryTracker([row()]), AT)).toEqual({
      sha: EARLIER_HEAD,
      runDir: RUN_DIR,
      verdict: 'Request Changes',
      findings: [FINDING],
      questions: [QUESTION],
    })
  })

  it('reads the review of a run that finished and was held, not posted', () => {
    expect(unpostedReview(memoryTracker([row({ state: 'reviewed' })]), AT)?.sha).toBe(EARLIER_HEAD)
  })

  it('never takes a run that failed partway, even when an earlier run left a review.json', () => {
    const partway = savedRun({ 'complete.json': undefined })
    expect(unpostedReview(memoryTracker([row()], { [RUN_DIR]: partway }), AT)).toBeUndefined()
    const nothing = { 'review.json': partway['review.json'] }
    expect(unpostedReview(memoryTracker([row()], { [RUN_DIR]: nothing }), AT)).toBeUndefined()
  })

  it('never takes a review that names another head than its row', () => {
    const stale = savedRun({ 'complete.json': JSON.stringify({ headSha: 'c'.repeat(40) }) })
    expect(unpostedReview(memoryTracker([row()], { [RUN_DIR]: stale }), AT)).toBeUndefined()
    const unmarked = savedRun({ 'complete.json': '{"headSha":1}' })
    expect(unpostedReview(memoryTracker([row()], { [RUN_DIR]: unmarked }), AT)).toBeUndefined()
    const garbled = savedRun({ 'complete.json': 'not json' })
    expect(unpostedReview(memoryTracker([row()], { [RUN_DIR]: garbled }), AT)).toBeUndefined()
  })

  it('needs the verifier and a review that parses', () => {
    for (const broken of [{ 'verifier.json': undefined }, { 'review.json': undefined }]) {
      const run = savedRun(broken)
      expect(unpostedReview(memoryTracker([row()], { [RUN_DIR]: run }), AT)).toBeUndefined()
    }
    const bad = savedRun({ 'review.json': '{"findings":[{"severity":"nope"}]}' })
    expect(unpostedReview(memoryTracker([row()], { [RUN_DIR]: bad }), AT)).toBeUndefined()
  })

  it('leaves out posted and skipped runs, other pull requests, this head and this directory', () => {
    const others = [
      row({ state: 'posted' }),
      row({ state: 'skipped' }),
      row({ pr: 8 }),
      row({ repo: 'o/other' }),
      row({ head: NEW_HEAD }),
      row({ head: 'abc' }),
      row({ runDir: null }),
      row({ runDir: AT.out }),
    ]
    for (const each of others) expect(unpostedReview(memoryTracker([each]), AT)).toBeUndefined()
  })

  it('matches the repository without regard to case, and ignores a repository with no tracker', () => {
    expect(unpostedReview(memoryTracker([row({ repo: 'O/R' })]), AT)?.sha).toBe(EARLIER_HEAD)
    expect(unpostedReview(memoryTracker([]), AT)).toBeUndefined()
  })

  it('takes the newest run that finished, skipping a newer one that did not', () => {
    const newer = 'd'.repeat(40)
    const older = 'e'.repeat(40)
    const runs = {
      '/state/runs/older': { ...savedRun(), 'complete.json': JSON.stringify({ headSha: older }) },
      '/state/runs/newer': savedRun({ 'complete.json': undefined }),
    }
    const rows = [
      row({ head: older, runDir: '/state/runs/older', startedAt: '2026-11-21T10:00:00.000Z' }),
      row({ head: newer, runDir: '/state/runs/newer', startedAt: '2026-11-22T10:00:00.000Z' }),
    ]
    expect(unpostedReview(memoryTracker(rows, runs), AT)?.sha).toBe(older)
  })

  it('prefers the newest of two finished runs, and sorts a row with no start last', () => {
    const newer = 'd'.repeat(40)
    const runs = {
      [RUN_DIR]: savedRun(),
      '/state/runs/newer': { ...savedRun(), 'complete.json': JSON.stringify({ headSha: newer }) },
    }
    const rows = [
      row({ startedAt: null }),
      row({ head: newer, runDir: '/state/runs/newer', startedAt: '2026-11-22T10:00:00.000Z' }),
    ]
    expect(unpostedReview(memoryTracker(rows, runs), AT)?.sha).toBe(newer)
    expect(unpostedReview(memoryTracker([...rows].reverse(), runs), AT)?.sha).toBe(newer)
  })
})

describe('unpostedReview beside a posted review', () => {
  const POSTED_HEAD = 'c'.repeat(40)
  const POSTED_RUN = '/state/runs/o/r/7-cccccccccccc'
  const posted = (startedAt: string) =>
    row({ head: POSTED_HEAD, state: 'posted', startedAt, runDir: POSTED_RUN })
  const at = { ...AT, after: POSTED_HEAD }

  it('takes a review that started after the posted one', () => {
    const rows = [posted('2026-11-22T09:00:00.000Z'), row()]
    expect(unpostedReview(memoryTracker(rows), at)?.sha).toBe(EARLIER_HEAD)
  })

  it('ignores a review that started before the posted one', () => {
    const rows = [posted('2026-11-22T11:00:00.000Z'), row()]
    expect(unpostedReview(memoryTracker(rows), at)).toBeUndefined()
  })

  it('takes none when this machine has no row for the posted review, so it cannot be ordered', () => {
    expect(unpostedReview(memoryTracker([row()]), at)).toBeUndefined()
  })

  it('takes a later held run of the posted head itself, which replaces its posted row when folded', () => {
    const again = row({ head: POSTED_HEAD, state: 'reviewed', runDir: RUN_DIR })
    const rows = [
      posted('2026-11-22T09:00:00.000Z'),
      { ...again, startedAt: '2026-11-22T10:00:00.000Z' },
    ]
    const found = unpostedReview(
      memoryTracker(rows, {
        [RUN_DIR]: savedRun({ 'complete.json': JSON.stringify({ headSha: POSTED_HEAD }) }),
      }),
      at,
    )
    expect(found?.sha).toBe(POSTED_HEAD)
  })

  it('ignores a run of the posted head that started before it was posted', () => {
    const before = row({
      head: POSTED_HEAD,
      state: 'reviewed',
      startedAt: '2026-11-22T08:00:00.000Z',
    })
    const rows = [before, posted('2026-11-22T09:00:00.000Z')]
    expect(unpostedReview(memoryTracker(rows), at)).toBeUndefined()
  })

  it('takes none after a posted row with no run before it, such as a carried approval', () => {
    const carriedHead = 'f'.repeat(40)
    const rows = [
      row({ head: 'a'.repeat(39) + '0' }),
      posted('2026-11-22T09:00:00.000Z'),
      row({ head: carriedHead, state: 'posted', startedAt: null, runDir: null }),
    ]
    expect(unpostedReview(memoryTracker(rows), { ...AT, after: carriedHead })).toBeUndefined()
  })

  it('keeps only the review that started after the posted one, and drops one with no start time', () => {
    const OLD = 'a'.repeat(39) + '0'
    const UNDATED = 'a'.repeat(39) + '1'
    const old = row({ head: OLD, startedAt: '2026-11-22T10:00:00.000Z', runDir: '/old' })
    const undated = row({ head: UNDATED, startedAt: null, runDir: '/undated' })
    const newer = row({ startedAt: '2026-11-22T11:00:00.000Z' })
    const runs = {
      '/old': savedRun({ 'complete.json': JSON.stringify({ headSha: OLD }) }),
      '/undated': savedRun({ 'complete.json': JSON.stringify({ headSha: UNDATED }) }),
      [RUN_DIR]: savedRun(),
    }
    const lookup = (rows: ReturnType<typeof row>[], after?: string) =>
      unpostedReview(memoryTracker(rows, runs), after === undefined ? AT : { ...AT, after })
    const post = posted('2026-11-22T10:30:00.000Z')
    // Each is a whole, saved review that qualifies when nothing orders it against a posted one.
    expect(lookup([old])?.sha).toBe(OLD)
    expect(lookup([undated])?.sha).toBe(UNDATED)
    // Beside a posted review, only the one that started after it is kept.
    expect(lookup([post, old, undated, newer], POSTED_HEAD)?.sha).toBe(EARLIER_HEAD)
    expect(lookup([post, old, undated], POSTED_HEAD)).toBeUndefined()
  })

  it('never takes the posted review itself', () => {
    const rows = [posted('2026-11-22T09:00:00.000Z')]
    expect(unpostedReview(memoryTracker(rows), at)).toBeUndefined()
  })
})

describe('reviewedBase', () => {
  const BASE = 'd'.repeat(40)
  const POSTED = row({ state: 'posted', head: EARLIER_HEAD })
  const context = (baseSha: string) => JSON.stringify({ title: 't', baseSha, lines: 3 })
  const at = { repo: 'O/R', pr: 7, headSha: EARLIER_HEAD }

  it('reads the base from the context of the run that posted the head', () => {
    const tracker = memoryTracker([POSTED], { [RUN_DIR]: { 'context.json': context(BASE) } })
    expect(reviewedBase(tracker, at)).toBe(BASE)
  })

  it('takes the newest posted run, and a held run of another directory does not change it', () => {
    const older = '/state/runs/older'
    const newest = '/state/runs/newest'
    const held = '/state/runs/held'
    const tracker = memoryTracker(
      [
        row({ state: 'posted', runDir: older }),
        row({ state: 'posted', runDir: newest }),
        row({ state: 'reviewed', runDir: held }),
      ],
      {
        [older]: { 'context.json': context('e'.repeat(40)) },
        [newest]: { 'context.json': context(BASE) },
        [held]: { 'context.json': context('f'.repeat(40)) },
      },
    )
    expect(reviewedBase(tracker, at)).toBe(BASE)
  })

  it('is unknown when a later run rewrote the directory of the posted review', () => {
    const tracker = memoryTracker([POSTED, row({ state: 'reviewed' })], {
      [RUN_DIR]: { 'context.json': context(BASE) },
    })
    expect(reviewedBase(tracker, at)).toBeUndefined()
  })

  it('is unknown without a posted run of this head, a run directory or a readable base', () => {
    expect(reviewedBase(memoryTracker([row()]), at)).toBeUndefined()
    expect(reviewedBase(memoryTracker([{ ...POSTED, runDir: null }]), at)).toBeUndefined()
    const unreadable = memoryTracker([POSTED], {
      [RUN_DIR]: { 'context.json': '{ "baseSha": 1 }' },
    })
    expect(reviewedBase(unreadable, at)).toBeUndefined()
    expect(reviewedBase(memoryTracker([POSTED], { [RUN_DIR]: {} }), at)).toBeUndefined()
    expect(reviewedBase(memoryTracker([POSTED]), { ...at, pr: 8 })).toBeUndefined()
  })
})
