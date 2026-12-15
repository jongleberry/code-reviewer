import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { claimRetryWriter, takeRequeue, readClaimOptions } from '../review/requeue-record.mts'
import { reviewCommand } from '../cli/command-review.mts'
import type { RunValues } from './command.mts'
import { APP, marker } from './fake-deps.mts'
import { PULL, runWith, setup as makeFake, type Fake } from './harness.mts'
import type { RunLine } from './output.mts'

let root: string
let stdout: string[]

async function run(fake: Fake, values: RunValues = PULL): Promise<{ code: number; line: RunLine }> {
  const { code, lines } = await runWith(fake, stdout, values)
  expect(lines).toHaveLength(1)
  return { code, line: lines[0] as RunLine }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-focus-'))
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

describe('runCommand with --focus', () => {
  it('passes the points of the file to the review', async () => {
    const focus = join(root, 'focus.txt')
    writeFileSync(focus, '- the retry is bounded\n- logging stays quiet\n')
    await run(makeFake(root), { ...PULL, focus })
    expect(vi.mocked(reviewCommand).mock.calls[0]?.[0]).toMatchObject({
      focusPoints: ['the retry is bounded', 'logging stays quiet'],
    })
  })

  it('keeps a restored request on hold with its original checks after wait takes it', async () => {
    const fake = makeFake(root, { labels: ['final-review:requested'], labeledBy: APP })
    const pull = { repo: 'acme/widgets', pr: 4 }
    const store = fake.deps.tracker()
    claimRetryWriter(fake.deps, pull, { hold: true, focusPoints: ['check the retry'] })()
    expect(takeRequeue(store, pull)).toBe(true)
    expect(takeRequeue(store, pull)).toBe(false)
    const git = fake.git.getMockImplementation()
    fake.git.mockRejectedValue(new Error('checkout failed'))
    expect((await run(fake)).line.outcome).toBe('error')
    stdout.length = 0
    if (git) fake.git.mockImplementation(git)
    const { line } = await run(fake)
    expect(line.held).toContain('post-hold')
    expect(readClaimOptions(store, pull)).toBeUndefined()
    expect(fake.io.postReview).not.toHaveBeenCalled()
    expect(vi.mocked(reviewCommand).mock.calls[0]?.[0]).toMatchObject({
      focusPoints: ['check the retry'],
    })
  })

  it('ignores superseded retry options when a different requester replaces the label', async () => {
    const fake = makeFake(root, { labels: ['final-review:requested'], labeledBy: 'peer' })
    const pull = { repo: 'acme/widgets', pr: 4 }
    claimRetryWriter(fake.deps, pull, { hold: true, focusPoints: ['obsolete'] })()
    expect((await run(fake)).line.outcome).toBe('posted')
    expect(vi.mocked(reviewCommand).mock.calls[0]?.[0]).not.toHaveProperty('focusPoints')
    expect(takeRequeue(fake.deps.tracker(), pull)).toBe(false)
  })

  it('keeps the hold when the label actor cannot be verified', async () => {
    const fake = makeFake(root, { labels: ['final-review:requested'] })
    const pull = { repo: 'acme/widgets', pr: 4 }
    claimRetryWriter(fake.deps, pull, { hold: true })()
    expect((await run(fake)).line.outcome).toBe('error')
    expect(fake.io.postReview).not.toHaveBeenCalled()
    expect(readClaimOptions(fake.deps.tracker(), pull)).toMatchObject({ hold: true })
  })

  it('passes no points without the flag', async () => {
    await run(makeFake(root))
    expect(vi.mocked(reviewCommand).mock.calls[0]?.[0]).not.toHaveProperty('focusPoints')
  })

  it('stops before any work when the file is missing, naming the flag and the file', async () => {
    const fake = makeFake(root)
    const { code, line } = await run(fake, { ...PULL, focus: join(root, 'missing.txt') })
    expect(code).toBe(12)
    expect(line.outcome).toBe('error')
    expect(line.reason).toContain('--focus')
    expect(line.reason).toContain('missing.txt')
    expect(fake.io.headSha).not.toHaveBeenCalled()
    expect(vi.mocked(reviewCommand)).not.toHaveBeenCalled()
  })
})

it('retires saved checks and hold when another review answered the request', async () => {
  const fake = makeFake(root, {
    labels: ['final-review:requested'],
    labeledBy: APP,
    reviews: [marker('Approve')],
  })
  const pull = { repo: 'acme/widgets', pr: 4 }
  claimRetryWriter(fake.deps, pull, { hold: true, focusPoints: ['old'] })()
  expect((await run(fake)).line.outcome).toBe('noop')
  expect(readClaimOptions(fake.deps.tracker(), pull)).toBeUndefined()
})
