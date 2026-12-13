import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { defaultExec, StallError } from '../review/benchmark/exec.mts'
import { runStep } from './runner.mts'
import { READ_ONLY } from './types.mts'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  execFile: Object.assign(vi.fn(), { [Symbol.for('nodejs.util.promisify.custom')]: spawn }),
}))

const step = { prompt: 'P', label: 'Step', maxTurns: 2, schema: {}, can: READ_ONLY }
const request = {
  ...step,
  transcript: true,
  stallTimeoutMs: 90_000,
}
const candidate = { harness: 'claude', model: 'a' }
const answer = { type: 'result', structured_output: { ok: true }, usage: { output_tokens: 3 } }

function fakeChild(ignoreTerm = false, code?: number) {
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  let output = ''
  stdout.on('data', (chunk) => {
    output += chunk.toString()
  })
  let exit!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<{ stdout: string }>((resolve, fail) => {
    exit = () => resolve({ stdout: output })
    reject = fail
  })
  const kill = vi.fn((signal = 'SIGTERM') => {
    if (ignoreTerm && signal === 'SIGTERM') return true
    const status = code === undefined ? { signal } : { code }
    const failure = { stdout: output, stderr: '', killed: true, ...status }
    reject(Object.assign(new Error('killed'), failure))
    return true
  })
  const child = { stdout, stderr, kill, exitCode: null, signalCode: null }
  spawn.mockReturnValueOnce(Object.assign(promise, { child }))
  return { stdout, stderr, kill, exit }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  spawn.mockReset()
})

it('lets Claude exit normally during the grace period', async () => {
  const child = fakeChild()
  const run = runStep(request, [candidate], defaultExec)
  child.stdout.write(JSON.stringify(answer) + '\n')
  child.exit()
  const result = await run
  vi.advanceTimersByTime(90_000)
  expect(child.kill).not.toHaveBeenCalled()
  expect(result.ran).toEqual({ ...candidate, waitedMs: 0 })
  expect(result.structured).toEqual({ ok: true })
})

it.each([undefined, 143])(
  'keeps the answer on deadline SIGTERM with exit code %s',
  async (code) => {
    const child = fakeChild(false, code)
    const run = runStep({ ...request, timeoutMs: 500 }, [candidate], defaultExec)
    child.stdout.write(JSON.stringify(answer) + '\n')
    child.kill('SIGTERM')
    expect(await run).toMatchObject({ structured: { ok: true }, ran: { killedAfterResult: true } })
  },
)

it('keeps a completed answer when Claude hangs through the exit grace period', async () => {
  const output = 'progress\n' + JSON.stringify(answer) + '\n'
  const child = fakeChild(true)
  const run = runStep(request, [candidate], defaultExec)
  child.stdout.write(output.slice(0, 15))
  child.stdout.write(output.slice(15))
  vi.advanceTimersByTime(29_999)
  expect(child.kill).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  child.stderr.write('cleanup')
  vi.advanceTimersByTime(4_999)
  expect(child.kill.mock.calls).toEqual([['SIGTERM']])
  vi.advanceTimersByTime(1)
  expect(child.kill.mock.calls).toEqual([['SIGTERM'], ['SIGKILL']])
  expect(await run).toMatchObject({
    structured: { ok: true },
    usage: { outputTokens: 3 },
    ran: { killedAfterResult: true },
  })
  expect(spawn).toHaveBeenCalledTimes(1)
})

it.each([
  ['silence', ''],
  ['a subagent answer', JSON.stringify({ ...answer, parent_tool_use_id: 'agent' }) + '\n'],
  ['an error', JSON.stringify({ ...answer, is_error: true }) + '\n'],
])('retries a stall after %s', async (_, output) => {
  const first = fakeChild()
  const second = fakeChild()
  const failure = expect(runStep(request, [candidate], defaultExec)).rejects.toMatchObject({
    cause: expect.any(StallError),
    ran: { failure: 'timeout' },
  })
  first.stdout.write(output)
  await vi.advanceTimersByTimeAsync(90_000)
  expect(spawn).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(90_000)
  expect(second.kill).toHaveBeenCalledOnce()
  await failure
})

it('waits through an early top-level answer and explorer activity for the last result', async () => {
  const child = fakeChild()
  const run = runStep(request, [candidate], defaultExec)
  const event = (value: object) => child.stdout.write(JSON.stringify(value) + '\n')
  event({
    type: 'assistant',
    parent_tool_use_id: null,
    message: {
      content: [
        { type: 'tool_use', name: 'Agent', id: 'agent', input: { subagent_type: 'explorer' } },
      ],
    },
  })
  event({ type: 'result', total_cost_usd: 0.1, num_turns: 2, structured_output: { findings: [] } })
  vi.advanceTimersByTime(20_000)
  event({
    type: 'assistant',
    parent_tool_use_id: 'agent',
    message: {
      content: [{ type: 'tool_use', name: 'Read', id: 'read', input: { file_path: 'a.ts' } }],
    },
  })
  vi.advanceTimersByTime(31_000)
  expect(child.kill).not.toHaveBeenCalled()
  event({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'agent' }] } })
  event(answer)
  vi.advanceTimersByTime(20_000)
  event({
    type: 'result',
    total_cost_usd: 0.9,
    num_turns: 8,
    structured_output: { findings: [{ title: 'final' }] },
  })
  vi.advanceTimersByTime(29_999)
  expect(child.kill).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(await run).toMatchObject({
    structured: { findings: [{ title: 'final' }] },
    usage: { costUsd: 0.9, turns: 8 },
  })
  vi.advanceTimersByTime(5_000)
  expect(child.kill.mock.calls).toEqual([['SIGTERM']])
})

it('resumes stall detection when stderr follows an answer', async () => {
  const child = fakeChild()
  const run = runStep(request, [candidate], defaultExec)
  child.stdout.write(JSON.stringify(answer) + '\n')
  child.stderr.write('working')
  vi.advanceTimersByTime(30_000)
  expect(child.kill).not.toHaveBeenCalled()
  vi.advanceTimersByTime(60_000)
  expect(child.kill.mock.calls).toEqual([[]])
  const retry = fakeChild()
  await vi.advanceTimersByTimeAsync(0)
  retry.stdout.write(JSON.stringify(answer))
  retry.exit()
  expect((await run).ran).toEqual({ ...candidate, waitedMs: 0 })
})

it('keeps a non-streamed JSON answer without a trailing newline', async () => {
  const child = fakeChild()
  const run = runStep({ ...request, transcript: false }, [candidate], defaultExec)
  child.stdout.write(JSON.stringify(answer))
  vi.advanceTimersByTime(30_000)
  expect(child.kill.mock.calls).toEqual([['SIGTERM']])
  expect(await run).toMatchObject({ structured: { ok: true }, ran: { killedAfterResult: true } })
})

it('records the hang when the CLI handles SIGTERM and exits cleanly', async () => {
  const child = fakeChild(true)
  const run = runStep(request, [candidate], defaultExec)
  child.stdout.write(JSON.stringify(answer) + '\n')
  vi.advanceTimersByTime(30_000)
  child.exit()
  expect((await run).ran.killedAfterResult).toBe(true)
  vi.advanceTimersByTime(5_000)
  expect(child.kill.mock.calls).toEqual([['SIGTERM']])
})
