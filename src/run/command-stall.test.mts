import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { gitTimeoutMs, takeStalledCalls } from '../gh-cli/call-timeout.mts'
import { createCommandRunner, type ExecFileText } from '../gh-cli/exec.mts'
import { createRetrier, withTimeoutRetry } from '../gh-cli/retry.mts'
import { PULL, runWith, setup } from './harness.mts'

let root: string
let stdout: string[]

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-stall-'))
  mkdirSync(join(root, 'tmp'))
  stdout = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout.push(String(chunk))
    return true
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  takeStalledCalls()
  rmSync(root, { recursive: true, force: true })
})

/** A run whose first `stalls` fetches of the head hit their time limit. */
function runStalling(stalls: number) {
  let left = stalls
  const exec: ExecFileText = async (_command, args) => {
    if (args.includes('fetch') && left-- > 0) {
      throw Object.assign(new Error('Command failed: git fetch'), { killed: true })
    }
    return { stdout: '' }
  }
  const fake = setup(root)
  fake.env.git = withTimeoutRetry(
    createCommandRunner('git', exec, undefined, gitTimeoutMs),
    createRetrier({ sleep: async () => undefined }),
  )
  return runWith(fake, stdout, PULL)
}

it('lists a stalled call the retry recovered from in problems, not in attention', async () => {
  const { lines } = await runStalling(1)
  expect(lines[0]).toMatchObject({
    outcome: 'posted',
    problems: [expect.stringMatching(/^git fetch was stopped after \d+s .*; it was tried again$/u)],
  })
  expect(lines[0]?.attention.join('\n')).not.toContain('git fetch')
})

it('fails the run and lists both stalls when the retry stalls too', async () => {
  const { lines } = await runStalling(2)
  expect(lines[0]).toMatchObject({
    outcome: 'error',
    reason: expect.stringContaining('git fetch was stopped'),
  })
  expect(lines[0]?.problems).toHaveLength(2)
})
