import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { diffOr } from './diff-unavailable.mts'
import { prepareReview } from './prepare.mts'
import { HEAD, OLD, fakeIo } from './prepare-fake-io.mts'

let out: string
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), 'prepare-since-'))
})
afterEach(() => rmSync(out, { recursive: true, force: true }))

describe('prepareReview since patch', () => {
  it('passes the checkout so the since diff can come from local git', async () => {
    const io = fakeIo({ reviewed: OLD })
    await prepareReview(io, { out, tree: '/tree' })
    // Fails if prepareSince stops handing the tree to compareDiff: the API would be the only source.
    expect(io.compareDiff).toHaveBeenCalledWith(OLD, HEAD, '/tree')
  })

  it('plans a full review, without throwing, when the since patch cannot be produced', async () => {
    const io = fakeIo({ reviewed: OLD })
    io.compareDiff.mockRejectedValue(new Error('the response contains too many lines'))
    const summary = await prepareReview(io, { out })
    // Fails if the compareDiff rejection is not caught: prepareReview rejects instead.
    expect(summary.plan).toMatchObject({ mode: 'full', effort: 'high' })
    // Fails if the reason falls back to the false "not an ancestor" wording.
    expect(summary.plan.reasons).toEqual([
      'The patch since the reviewed SHA was unavailable (the response contains too many lines): high effort.',
    ])
    expect(summary.written).not.toContain('since.patch')
    expect(existsSync(join(out, 'since.patch'))).toBe(false)
  })

  it.each([
    ['Command failed: gh api x\nthe response is too big\n', 'the response is too big'],
    ['Command failed: gh api x', 'Command failed: gh api x'],
    ['', 'no reason given'],
  ])('names %j as %j', async (message, named) => {
    const io = fakeIo({ reviewed: OLD })
    io.compareDiff.mockRejectedValue(new Error(message))
    const summary = await prepareReview(io, { out })
    expect(summary.plan.reasons[0]).toContain(`unavailable (${named})`)
  })

  it('names both reasons when neither git nor GitHub could produce the since patch', async () => {
    const local = new Error('Command failed: git -C /tree diff mmm hhh\nfatal: bad object hhh\n')
    const api = new Error(
      'Command failed: gh api repos/o/r/compare/x...y\nHTTP 406: the diff exceeded the maximum number of files (300)\n',
    )
    const unavailable = await diffOr(
      () => Promise.reject(local),
      () => Promise.reject(api),
      new Set(),
    ).catch((caught: unknown) => caught)
    const io = fakeIo({ reviewed: OLD })
    io.compareDiff.mockRejectedValue(unavailable)
    const summary = await prepareReview(io, { out })
    expect(summary.plan.reasons[0]).toContain('fatal: bad object hhh')
    expect(summary.plan.reasons[0]).toContain('the diff exceeded the maximum number of files (300)')
  })

  it('names a rejection that is not an Error', async () => {
    const io = fakeIo({ reviewed: OLD })
    io.compareDiff.mockRejectedValue('plain')
    const summary = await prepareReview(io, { out })
    expect(summary.plan.reasons[0]).toContain('unavailable (plain)')
  })
})
