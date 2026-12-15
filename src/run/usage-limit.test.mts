import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { reviewCommand } from '../cli/command-review.mts'
import { fakeDeps } from './fake-deps.mts'
import { PULL, runWith, setup, type Fake } from './harness.mts'
import { failedLine } from './stage-fields.mts'
import type { RunLine } from './output.mts'

const RESET = 'Dec 4, 11pm (America/Los_Angeles)'
const REASON = `Skill selection failed, so no review was run: claude usage limit reached; resets ${RESET}`
const STEP = {
  step: 'selection',
  harness: 'claude',
  model: 'haiku',
  waitedMs: 0,
  failure: 'usage_limit',
  usageLimit: { resetText: RESET, resetsAt: '2026-12-05T07:00:00.000Z' },
}

let root: string
let stdout: string[]

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-usage-limit-'))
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

async function run(fake: Fake) {
  const { code, lines } = await runWith(fake, stdout, PULL)
  expect(lines).toHaveLength(1)
  return { code, line: lines[0] as RunLine }
}

describe('failedLine', () => {
  it('is null for a run with no run directory', () => {
    expect(
      failedLine(
        {},
        { error: 'no directory' },
        fakeDeps({ stateDir: join(root, 'state') }).deps.tracker(),
      ).usageLimit,
    ).toBeNull()
  })
})

describe('runCommand when a usage limit stops the review', () => {
  it('reports the one-line reason and the harness, reset text and reset time', async () => {
    const { code, line } = await run(
      setup(root, {}, { ok: false, error: REASON, failedSteps: [STEP] }),
    )
    expect(code).toBe(13)
    expect(line).toMatchObject({
      outcome: 'error',
      reason: REASON,
      attention: [REASON],
      usageLimit: { harness: 'claude', resetText: RESET, resetsAt: '2026-12-05T07:00:00.000Z' },
    })
  })

  it('carries a reset the harness could not read as null fields', async () => {
    const step = { ...STEP, usageLimit: {} }
    const { line } = await run(setup(root, {}, { ok: false, error: REASON, failedSteps: [step] }))
    expect(line.usageLimit).toEqual({ harness: 'claude', resetText: null, resetsAt: null })
  })

  it.each([
    ['no failed steps', []],
    [
      'a step that failed another way',
      [{ step: 'selection', harness: 'claude', failure: 'crash' }],
    ],
  ])('leaves usageLimit null for %s', async (_name, failedSteps) => {
    const { line } = await run(setup(root, {}, { ok: false, error: 'boom', failedSteps }))
    expect(line.usageLimit).toBeNull()
  })
})
