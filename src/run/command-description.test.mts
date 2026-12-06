import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { reviewCommand } from '../cli/command-review.mts'
import type { RunValues } from './command.mts'
import { DESCRIPTION, marker, markerWithDescription } from './fake-deps.mts'
import { PULL, runWith, setup as makeFake, type Fake } from './harness.mts'
import type { RunLine } from './output.mts'

let root: string
let stdout: string[]

const setup = (reviews: string[]) => makeFake(root, { reviews }, {})

async function run(fake: Fake, values: RunValues = PULL): Promise<{ code: number; line: RunLine }> {
  const { code, lines } = await runWith(fake, stdout, values)
  expect(lines).toHaveLength(1)
  return { code, line: lines[0] as RunLine }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-description-'))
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

describe('runCommand on a reviewed head whose description may have changed', () => {
  it.each([
    ['still the description the review read', markerWithDescription('Approve', DESCRIPTION)],
    ['not recorded by a review posted before the hash existed', marker('Approve')],
  ])('declines it when the description is %s', async (_name, review) => {
    const fake = setup([review])
    const { code, line } = await run(fake)
    expect(code).toBe(11)
    expect(line.reason).toBe('head already reviewed (verdict Approve)')
    expect(vi.mocked(reviewCommand)).not.toHaveBeenCalled()
  })

  it('reviews it again when the description changed since the review', async () => {
    const fake = setup([markerWithDescription('Approve', 'e'.repeat(64))])
    const { code } = await run(fake)
    expect(code).toBe(0)
    expect(vi.mocked(reviewCommand)).toHaveBeenCalled()
    // Its own run directory, so the earlier review's evidence is not wiped.
    expect(vi.mocked(reviewCommand).mock.calls[0]?.[0].out).toMatch(/-ddddddddd$/u)
  })

  it('keeps the usual run directory for a head not reviewed before under another description', async () => {
    const fake = setup([marker('Approve')])
    await run(fake, { ...PULL, force: true })
    expect(vi.mocked(reviewCommand).mock.calls[0]?.[0].out).toMatch(/-aaaaaaaaaaaa$/u)
  })

  it('reviews it again with --force whatever the description', async () => {
    const fake = setup([markerWithDescription('Approve', DESCRIPTION)])
    expect((await run(fake, { ...PULL, force: true })).code).toBe(0)
    expect(vi.mocked(reviewCommand)).toHaveBeenCalled()
    // The usual run directory: --force plans as it always did.
    expect(vi.mocked(reviewCommand).mock.calls[0]?.[0].out).toMatch(/-aaaaaaaaaaaa$/u)
  })
})
