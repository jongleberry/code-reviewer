import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { reviewCommand } from '../cli/command-review.mts'
import { runDirFor } from './run-dir.mts'
import { HEAD, marker, type FakeOptions } from './fake-deps.mts'
import { PULL, runWith, setup as makeFake } from './harness.mts'

let root: string
let stdout: string[]

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-reviewed-'))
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

const setup = (options: Partial<FakeOptions>) =>
  makeFake(root, { reviews: [marker('Approve')], labels: ['final-review:requested'], ...options })

describe('a head is reviewed only when its check finished', () => {
  it('answers a re-request on a head whose check completed, without a review', async () => {
    const fake = setup({})
    const { code, lines } = await runWith(fake, stdout, PULL)
    expect(code).toBe(11)
    expect(lines[0]).toMatchObject({ outcome: 'noop' })
    expect(reviewCommand).not.toHaveBeenCalled()
    expect(fake.labels).toEqual([])
  })

  it('reviews a head reviewed before the check existed, so it can be approved', async () => {
    const fake = setup({ legacyHead: true })
    const { code } = await runWith(fake, stdout, PULL)
    expect(code).toBe(0)
    expect(reviewCommand).toHaveBeenCalled()
  })

  it('reviews a head whose check was left open by a post that did not finish', async () => {
    const fake = setup({ openCheck: true })
    const { code } = await runWith(fake, stdout, PULL)
    expect(code).toBe(0)
    expect(reviewCommand).toHaveBeenCalled()
  })

  it('stops with the reason, dropping nothing, when the check cannot be read', async () => {
    const fake = setup({})
    fake.deps.runner.mockReturnValue(async () => {
      throw new Error('HTTP 502')
    })
    const { code, lines } = await runWith(fake, stdout, PULL)
    expect(code).toBe(13)
    expect(lines[0]?.reason).toContain('whether it is reviewed is unknown: HTTP 502')
    expect(reviewCommand).not.toHaveBeenCalled()
    expect(fake.labels).toEqual(['final-review:requested'])
  })

  it('reviews a head with no finished check in a fresh directory, so the posted review keeps its files', async () => {
    const fake = setup({ legacyHead: true })
    const posted = runDirFor(fake.deps as never, 'acme/widgets', 4, HEAD)
    mkdirSync(posted, { recursive: true })
    writeFileSync(join(posted, 'report.json'), '{}')
    const { lines } = await runWith(fake, stdout, PULL)
    expect(existsSync(join(posted, 'report.json'))).toBe(true)
    expect(lines[0]?.runDir).toMatch(/-r[0-9a-z]+$/u)
    expect(lines[0]?.runDir).not.toBe(posted)
  })
})
