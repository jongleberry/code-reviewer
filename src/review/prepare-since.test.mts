import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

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
    expect(summary.written).not.toContain('since.patch')
    expect(existsSync(join(out, 'since.patch'))).toBe(false)
  })
})
