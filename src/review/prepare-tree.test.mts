import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { DiffUnavailableError } from './diff-unavailable.mts'
import { prepareReview } from './prepare.mts'
import { HEAD, OLD, fakeIo } from './prepare-fake-io.mts'

let out: string
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), 'prepare-tree-'))
})
afterEach(() => rmSync(out, { recursive: true, force: true }))

describe('prepareReview after GitHub refused the diff', () => {
  const refusal = new DiffUnavailableError('no lock', 'too_large', true)

  it('reports a moved head, not the size refusal, when a push followed the refused diff', async () => {
    const io = fakeIo()
    io.diff.mockRejectedValue(refusal)
    io.treeHead.mockResolvedValue(OLD)
    await expect(prepareReview(io, { out, tree: '/tree' })).rejects.toThrow(
      `--tree /tree is at ${OLD}, not the pull request head ${HEAD}`,
    )
  })

  it('keeps the refusal when the checkout is at the refused head, or there is no tree', async () => {
    const io = fakeIo()
    io.diff.mockRejectedValue(refusal)
    await expect(prepareReview(io, { out, tree: '/tree' })).rejects.toBe(refusal)
    await expect(prepareReview(io, { out })).rejects.toBe(refusal)
  })

  it('keeps any other read failure as it is, without checking the head', async () => {
    const failure = new Error('conversation unavailable')
    const io = fakeIo()
    io.conversation.mockRejectedValue(failure)
    io.treeHead.mockResolvedValue(OLD)
    await expect(prepareReview(io, { out, tree: '/tree' })).rejects.toBe(failure)
  })
})

describe('prepareReview after one of its first reads failed', () => {
  it('waits for its other reads after one fails, and rejects with the first failure', async () => {
    const io = fakeIo()
    const first = new Error('files are down')
    let settled = false
    io.files.mockRejectedValue(first)
    io.conversation.mockImplementation(async () => {
      await setImmediate()
      settled = true
      throw new Error('later failure')
    })
    await expect(prepareReview(io, { out })).rejects.toBe(first)
    expect(settled).toBe(true)
  })
})
