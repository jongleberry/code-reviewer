import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_PLAN_VALUES } from './plan-settings.mts'
import { prepareReview } from './prepare.mts'
import { BASE, HEAD, OLD, fakeIo } from './prepare-fake-io.mts'

let out: string
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), 'prepare-rewrite-'))
})
afterEach(() => rmSync(out, { recursive: true, force: true }))

const read = (name: string) => readFileSync(join(out, name), 'utf8')

describe('after history was rewritten', () => {
  const diverged = { status: 'diverged', paths: [], lines: 0 }
  const change = {
    tree: 'e'.repeat(40),
    patch:
      'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -3 +3 @@\n-x\n+y\n',
    zeroContext: '@@ -3 +3 @@\n',
    files: [{ path: 'src/a.ts', lines: 2 }],
  }

  const REVIEWED_BASE = 'f'.repeat(40)
  const recorded = { tree: '/tree', reviewedBase: () => REVIEWED_BASE }

  it('writes how the own diff changed, and plans a follow-up from the reviewed head', async () => {
    const io = fakeIo({ reviewed: OLD, since: diverged, own: { change } })
    const summary = await prepareReview(io, { out, ...recorded })
    expect(io.ownChange).toHaveBeenCalledWith('/tree', {
      reviewedSha: OLD,
      reviewedBaseSha: REVIEWED_BASE,
      baseSha: BASE,
      headSha: HEAD,
    })
    expect(io.compareDiff).not.toHaveBeenCalled()
    expect(summary.written).toEqual(
      expect.arrayContaining(['since.patch', 'since/INDEX.md', 'since-lines.patch']),
    )
    expect(read('since-lines.patch')).toBe(change.zeroContext)
    expect(summary.plan).toMatchObject({ mode: 'light', sinceSha: OLD, sinceRewritten: true })
    expect(summary.sqlReview?.highEffort('high')).toMatchObject({
      mode: 'full',
      effort: 'high',
      sinceSha: null,
    })
    expect(summary.problems).toBeUndefined()
  })

  it('reviews in full, and writes no since-diff, when the own diff renames a file', async () => {
    const files = [{ path: 'tests/a.ts', lines: 2, renamed: true }]
    const io = fakeIo({ reviewed: OLD, since: diverged, own: { change: { ...change, files } } })
    const summary = await prepareReview(io, { out, ...recorded })
    expect(summary.plan).toMatchObject({ mode: 'full', sinceSha: null })
    expect(summary.plan.reasons[0]).toContain('renames files (tests/a.ts)')
    expect(summary.written).not.toContain('since-lines.patch')
    expect(existsSync(join(out, 'since.patch'))).toBe(false)
  })

  it('reviews in full and records the problem when git cannot compute it', async () => {
    const io = fakeIo({ reviewed: OLD, since: diverged, own: { problem: 'conflicts' } })
    const summary = await prepareReview(io, { out, ...recorded })
    expect(summary.plan).toMatchObject({ mode: 'full', sinceSha: null })
    expect(summary.plan.reasons[0]).toContain('could not be computed (conflicts)')
    expect(summary.problems).toEqual(['conflicts'])
    expect(existsSync(join(out, 'since-lines.patch'))).toBe(false)
  })

  it('reviews in full when the own diff changed in many lines', async () => {
    const files = [{ path: 'src/a.ts', lines: 120 }]
    const io = fakeIo({ reviewed: OLD, since: diverged, own: { change: { ...change, files } } })
    const summary = await prepareReview(io, { out, ...recorded, values: DEFAULT_PLAN_VALUES })
    expect(summary.plan.reasons[0]).toContain('more than 100')
  })

  it('reviews in full, and says why, when the base of the earlier review is not recorded', async () => {
    const io = fakeIo({ reviewed: OLD, since: diverged, own: { change } })
    const summary = await prepareReview(io, { out, tree: '/tree' })
    expect(io.ownChange).not.toHaveBeenCalled()
    expect(summary.plan).toMatchObject({ mode: 'full', sinceSha: null })
    expect(summary.plan.reasons[0]).toContain('is not recorded on this machine')
    expect(summary.problems).toEqual([
      'The base the earlier review used is not recorded on this machine.',
    ])
  })

  it('measures nothing without a checkout', async () => {
    const io = fakeIo({ reviewed: OLD, since: diverged })
    await prepareReview(io, { out })
    expect(io.ownChange).not.toHaveBeenCalled()
  })
})
