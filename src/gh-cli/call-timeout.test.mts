import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  CallTimeoutError,
  callName,
  GH_TIMEOUT_MS,
  gitTimeoutMs,
  MAX_STALLS,
  recordStall,
  takeStalledCalls,
} from './call-timeout.mts'
import { appRunner } from './auth.mts'
import { createCommandRunner, type ExecFileText } from './exec.mts'
import { classifyFailure } from './failure.mts'
import { createRetrier, withRetry, withTimeoutRetry } from './retry.mts'

const READ = ['api', 'repos/o/r/pulls/1']
const REVIEW_POST = ['api', '--method', 'POST', 'repos/o/r/pulls/1/reviews', '--input', 'f']
const LABEL_POST = ['api', '--method', 'POST', 'repos/o/r/issues/1/labels', '-f', 'labels[]=x']
const FETCH = ['-C', '/clone', 'fetch', '--quiet', 'origin', 'abc']

const retrier = () => createRetrier({ sleep: async () => undefined, random: () => 0.5 })

/** What execFile rejects with when its timeout stops the child. */
const killed = () => Object.assign(new Error('Command failed: x'), { killed: true, stderr: '' })

/** An exec that hits its limit this many times, then answers `ok`. */
function stalling(times: number) {
  let left = times
  return vi.fn<ExecFileText>(async () => {
    if (left-- > 0) throw killed()
    return { stdout: 'ok' }
  })
}

afterEach(() => {
  takeStalledCalls()
})

describe('gitTimeoutMs', () => {
  it('limits the network subcommands behind global options, and clone the longest', () => {
    const fetch = gitTimeoutMs(FETCH) ?? 0
    const clone = gitTimeoutMs(['-c', 'a=b', 'clone', 'url']) ?? 0
    expect(gitTimeoutMs(['--no-pager', 'ls-remote', 'origin'])).toBeGreaterThan(0)
    expect(fetch).toBeGreaterThan(0)
    expect(clone).toBeGreaterThan(fetch)
  })

  it('leaves local commands alone, one with a network word as an argument included', () => {
    expect(gitTimeoutMs(['-C', 'fetch', 'diff', 'clone'])).toBeUndefined()
    expect(gitTimeoutMs(['--version'])).toBeUndefined()
  })
})

describe('callName', () => {
  it.each([
    ['git', FETCH, 'git fetch'],
    ['git', ['--version'], 'git'],
    ['gh', READ, 'gh api repos/o/r/pulls/1'],
    ['gh', ['api', 'search/issues?q=secret'], 'gh api search/issues'],
    ['gh', REVIEW_POST, 'gh api POST repos/o/r/pulls/1/reviews'],
    ['gh', ['api', 'graphql', '-f', 'query=query { x }'], 'gh api graphql'],
    ['gh', ['pr', 'diff', '1'], 'gh pr diff'],
    ['gh', [], 'gh'],
    ['tar', ['-xf', '/private'], 'tar'],
  ])('names %s %j without its values', (command, args, name) => {
    expect(callName(command, args)).toBe(name)
  })
})

describe('a runner with a limit', () => {
  it.skipIf(process.platform === 'win32')('stops a real command and names it', async () => {
    const pending = createCommandRunner('sleep', undefined, undefined, 50)(['30'])
    const error = await pending.catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(CallTimeoutError)
    expect(error).toMatchObject({ call: 'sleep', cause: { killed: true } })
    expect((error as CallTimeoutError).durationMs).toBeLessThan(30_000)
    expect(takeStalledCalls()).toEqual([expect.stringMatching(/^sleep was stopped after \d+s/u)])
    expect(takeStalledCalls()).toEqual([])
  })

  it('leaves an ordinary failure, an abort and a kill of an unlimited command as they are', async () => {
    const failed = Object.assign(new Error('exit 1'), { killed: false })
    const fails: ExecFileText = async () => Promise.reject(failed)
    await expect(createCommandRunner('git', fails, undefined, 5)([])).rejects.toBe(failed)

    const controller = new AbortController()
    const stopped = killed()
    const aborts: ExecFileText = async () => {
      controller.abort()
      throw stopped
    }
    const limited = createCommandRunner('git', aborts, undefined, 5)
    await expect(limited([], controller.signal)).rejects.toBe(stopped)
    await expect(createCommandRunner('git', aborts)([])).rejects.toBe(stopped)
    expect(takeStalledCalls()).toEqual([])
  })
})

describe('takeStalledCalls', () => {
  it('keeps only the newest stalls when nothing reads them', () => {
    for (let at = 0; at <= MAX_STALLS; at += 1) {
      recordStall(new CallTimeoutError(`call-${at}`, 1000, undefined))
    }
    const kept = takeStalledCalls()
    expect(kept).toHaveLength(MAX_STALLS)
    expect(kept[0]).toMatch(/^call-1 /u)
    expect(kept.at(-1)).toMatch(new RegExp(`^call-${MAX_STALLS} `, 'u'))
  })
})

describe('retrying a call stopped at its limit', () => {
  const gh = (exec: ExecFileText) =>
    withRetry(createCommandRunner('gh', exec, undefined, GH_TIMEOUT_MS), retrier())
  const git = (exec: ExecFileText) =>
    withTimeoutRetry(createCommandRunner('git', exec, undefined, gitTimeoutMs), retrier())

  it.each([
    ['gh read', gh, READ],
    ['gh write that is safe to repeat', gh, LABEL_POST],
    ['git fetch', git, FETCH],
  ])('runs a %s once more and reports the stall although it recovered', async (_, build, args) => {
    const exec = stalling(1)
    await expect(build(exec)(args)).resolves.toBe('ok')
    expect(exec).toHaveBeenCalledTimes(2)
    expect(takeStalledCalls()).toEqual([expect.stringContaining('; it was tried again')])
  })

  it.each([
    ['gh', gh, READ],
    ['git', git, FETCH],
  ])('gives up on %s after the second stall', async (_, build, args) => {
    const exec = stalling(5)
    await expect(build(exec)(args)).rejects.toBeInstanceOf(CallTimeoutError)
    expect(exec).toHaveBeenCalledTimes(2)
    expect(takeStalledCalls()).toEqual([
      expect.stringContaining('; it was tried again'),
      expect.stringContaining('; it was not tried again'),
    ])
  })

  it.each([
    ['gh', withRetry, READ],
    ['git', withTimeoutRetry, FETCH],
  ])(
    'does not claim a retry of %s that an abort during the wait stopped',
    async (_, wrap, args) => {
      const controller = new AbortController()
      const waiting = createRetrier({
        sleep: async (_ms, signal) => {
          controller.abort()
          signal?.throwIfAborted()
        },
      })
      const exec = stalling(1)
      const run = wrap(createCommandRunner('x', exec, undefined, 5), waiting)
      await expect(run(args, controller.signal)).rejects.toThrow()
      expect(exec).toHaveBeenCalledOnce()
      expect(takeStalledCalls()).toEqual([expect.stringContaining('; it was not tried again')])
    },
  )

  it('never repeats a write that may have landed, and lets its caller read it back', async () => {
    const exec = stalling(1)
    const error = await gh(exec)(REVIEW_POST).catch((reason: unknown) => reason)
    expect(exec).toHaveBeenCalledOnce()
    // `submit` reads the reviews back only after a transient failure.
    expect(classifyFailure(error).kind).toBe('transient')
    expect(takeStalledCalls()).toEqual([expect.stringContaining('; it may have landed')])
  })

  it('does not retry any other git failure', async () => {
    const exec = vi.fn<ExecFileText>(async () => Promise.reject(new Error('HTTP 502')))
    await expect(git(exec)(FETCH)).rejects.toThrow('HTTP 502')
    expect(exec).toHaveBeenCalledOnce()
  })

  it('limits calls made as the App too', async () => {
    const exec = vi.fn<ExecFileText>(async () => ({ stdout: 'ok' }))
    await appRunner(async () => 't', 'o', 'r', exec)(READ)
    expect(exec.mock.calls[0]?.[2]?.timeout).toBe(GH_TIMEOUT_MS)
  })
})
