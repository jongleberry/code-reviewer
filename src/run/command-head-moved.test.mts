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
  it('puts the request back when the head moved, so wait offers the pull request again', async () => {
    const fake = setup()
    vi.mocked(fake.io.postReview).mockRejectedValue(moved())
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(line.problems).toEqual([])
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
})
