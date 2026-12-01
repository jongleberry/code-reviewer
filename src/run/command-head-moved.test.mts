import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { reviewCommand } from '../cli/command-review.mts'
import { HeadMovedError } from '../review/head-moved.mts'
import { HEAD } from './fake-deps.mts'
import { PULL, runWith, setup as makeFake, type Fake } from './harness.mts'
import type { RunLine } from './output.mts'

let root: string
let stdout: string[]

const setup = () => makeFake(root, {}, {})

async function run(fake: Fake): Promise<{ code: number; line: RunLine }> {
  const { code, lines } = await runWith(fake, stdout, PULL)
  expect(lines).toHaveLength(1)
  return { code, line: lines[0] as RunLine }
}

const moved = () => new HeadMovedError('b'.repeat(40), HEAD)

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-head-moved-'))
  mkdirSync(join(root, 'tmp'))
  stdout = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout.push(String(chunk))
    return true
  })
  vi.mocked(reviewCommand).mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('run when the head moved before the post', () => {
  it('reviews the new head and posts it, without releasing the claim', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockRejectedValueOnce(moved())
    const { code, line } = await run(fake)
    expect(code).toBe(0)
    expect(line.outcome).toBe('posted')
    expect(reviewCommand).toHaveBeenCalledTimes(2)
    // The follow-up holds the claim already, so it reviews without a request label.
    expect(vi.mocked(reviewCommand).mock.calls[1]?.[0]).toMatchObject({ force: true })
    // The claim was released once, by the post that finished the run.
    expect(vi.mocked(fake.labelIo.remove).mock.calls).toEqual([
      ['final-review:requested'],
      ['final-review:in-progress'],
    ])
    expect(fake.labels).toEqual(['final-review:complete'])
  })

  it('puts the request back and says so once the head moved three times', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockRejectedValue(moved())
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(reviewCommand).toHaveBeenCalledTimes(3)
    expect(line.problems).toEqual([])
    expect(line.attention).toEqual([expect.stringContaining('the head kept moving')])
    expect(fake.labels).toEqual(['final-review:requested'])
  })

  it('removes a request the author added while the run was claimed, then adds it again', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementation(async () => {
      // The author's re-request lands during the run; count only the release's label calls.
      fake.labels.push('final-review:requested')
      vi.mocked(fake.labelIo.remove).mockClear()
      vi.mocked(fake.labelIo.add).mockClear()
      throw moved()
    })
    await run(fake)
    const names = [
      ...vi.mocked(fake.labelIo.remove).mock.calls.map(([name]) => `remove:${name}`),
      ...vi.mocked(fake.labelIo.add).mock.calls.map(([names]) => `add:${names.join()}`),
    ]
    expect(names).toEqual([
      'remove:final-review:in-progress',
      'remove:final-review:requested',
      'add:final-review:requested',
    ])
    expect(fake.labels).toEqual(['final-review:requested'])
  })

  it('reports a requeue that failed after the head moved', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockRejectedValue(moved())
    vi.mocked(fake.labelIo.remove).mockImplementation(async (name) => {
      if (name === 'final-review:in-progress') throw new Error('labels are down')
      fake.labels.splice(fake.labels.indexOf(name), 1)
    })
    const { line } = await run(fake)
    expect(line.problems).toEqual(['could not release the claim: labels are down'])
    expect(line.attention).toContain('could not release the claim: labels are down')
  })

  it("stops without posting or releasing when the claim is no longer this run's", async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      fake.labels.splice(fake.labels.indexOf('final-review:in-progress'), 1)
      throw moved()
    })
    const { code, line } = await run(fake)
    expect(code).toBe(11)
    expect(line.outcome).toBe('noop')
    expect(reviewCommand).toHaveBeenCalledTimes(1)
    expect(fake.io.postReview).toHaveBeenCalledTimes(1)
    expect(fake.labelIo.remove).not.toHaveBeenCalledWith('final-review:in-progress')
  })

  it('stops when a hold appeared while the head moved', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      fake.labels.push('final-review:held')
      throw moved()
    })
    expect((await run(fake)).line.outcome).toBe('noop')
    expect(reviewCommand).toHaveBeenCalledTimes(1)
  })

  it('puts the request back when the new head cannot be read, so it is not stranded', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      vi.mocked(fake.io.listReviews).mockRejectedValue(new Error('GitHub 502'))
      throw moved()
    })
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(line.reason).toContain('the moved head could not be set up')
    expect(line.reason).toContain('GitHub 502')
    expect(line.attention).toContain(line.reason)
    expect(fake.labels).toEqual(['final-review:requested'])
  })

  it('puts the request back when the new head cannot be fetched', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockImplementationOnce(async () => {
      fake.git.mockRejectedValue(new Error('fetch failed'))
      throw moved()
    })
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(line.reason).toContain('fetch failed')
    expect(fake.labels).toEqual(['final-review:requested'])
  })
})
