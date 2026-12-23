import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import {
  CallTimeoutError,
  FULL_HISTORY_TIMEOUT_MS,
  GH_TIMEOUT_MS,
  gitTimeoutMs,
  takeStalledCalls,
} from '../gh-cli/call-timeout.mts'
import { processRetrier, takeRetryCount } from '../gh-cli/retry.mts'
import { defaultExec, ExecError, type Exec } from './benchmark/exec.mts'
import { prepareSnapshot } from './benchmark/snapshot.mts'
import { limitedGh, limitedGit } from './limited-exec.mts'

const FETCH = ['-C', '/clone', 'fetch', 'origin', 'abc']

beforeEach(() => {
  vi.spyOn(processRetrier, 'sleep').mockResolvedValue()
})
afterEach(() => {
  vi.restoreAllMocks()
  takeStalledCalls()
  takeRetryCount()
})

it('retries a real process stopped at its limit once, and reports both stalls', async () => {
  const exec = vi.fn<Exec>((_command, _args, options) =>
    defaultExec(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], options),
  )
  await expect(limitedGit(exec, () => 50)(FETCH)).rejects.toBeInstanceOf(CallTimeoutError)
  expect(exec).toHaveBeenCalledTimes(2)
  expect(takeStalledCalls()).toEqual([
    expect.stringMatching(/^git fetch was stopped .*; it was tried again$/u),
    expect.stringMatching(/^git fetch was stopped .*; it was not tried again$/u),
  ])
})

it('keeps the error of a command that failed by itself', async () => {
  const cause = Object.assign(new Error('Command failed'), { killed: false })
  const failed = new ExecError('gh exited with 1', 1, '', cause)
  const exec = vi.fn<Exec>(async () => Promise.reject(failed))
  await expect(limitedGh(exec)(['pr', 'view', '1'])).rejects.toBe(failed)
  await expect(limitedGit(exec)(FETCH)).rejects.toBe(failed)
  expect(exec).toHaveBeenCalledTimes(2)
  expect(takeStalledCalls()).toEqual([])
})

it('limits only the git commands that use the network', async () => {
  const exec = vi.fn<Exec>(async () => 'out')
  await expect(limitedGit(exec)(FETCH)).resolves.toBe('out')
  await limitedGit(exec)(['rev-parse', 'HEAD'])
  expect(exec.mock.calls.map(([, , options]) => options?.timeoutMs)).toEqual([
    gitTimeoutMs(FETCH),
    undefined,
  ])
})

it('limits every GitHub call of a benchmark snapshot, its full-history fetch the longest', async () => {
  const root = mkdtempSync(join(tmpdir(), 'limited-exec-'))
  try {
    const limits = new Map<string, number | undefined>()
    const exec: Exec = async (command, args, options) => {
      const call = command === 'gh' ? `gh ${args[0]}` : args.includes('fetch') ? 'fetch' : ''
      if (call !== '') limits.set(call, options?.timeoutMs)
      if (call === 'gh pr') return JSON.stringify({ body: '', baseRefName: 'main' })
      return args.includes('diff') ? 'diff --git a/a.ts b/a.ts' : ''
    }
    await prepareSnapshot(
      {
        id: 'case-1',
        repo: 'acme/widgets',
        pr: 9,
        title: 'My title',
        baseSha: 'a'.repeat(40),
        headSha: 'b'.repeat(40),
        kind: 'negative',
        reason: '',
        expected: [],
      },
      join(root, 'cache'),
      join(root, 'work'),
      exec,
    )
    expect(Object.fromEntries(limits)).toEqual({
      'gh repo': GH_TIMEOUT_MS,
      fetch: FULL_HISTORY_TIMEOUT_MS,
      'gh pr': GH_TIMEOUT_MS,
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
