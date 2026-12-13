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

const request = {
  prompt: 'P',
  label: 'Step',
  maxTurns: 2,
  schema: {},
  can: READ_ONLY,
  transcript: true,
  stallTimeoutMs: 90_000,
}
const candidate = { harness: 'claude', model: 'a' }
const answer = { type: 'result', structured_output: { ok: true }, usage: { output_tokens: 3 } }

function fakeChild() {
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
    reject(Object.assign(new Error('killed'), { stdout: output, stderr: '', killed: true, signal }))
    return true
  })
  spawn.mockReturnValueOnce(Object.assign(promise, { child: { stdout, stderr, kill } }))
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

it('keeps the answer when execFile reaches its deadline during grace', async () => {
  const child = fakeChild()
  const run = runStep({ ...request, timeoutMs: 500 }, [candidate], defaultExec)
  child.stdout.write(JSON.stringify(answer) + '\n')
  child.kill('SIGTERM')
  expect(await run).toMatchObject({ structured: { ok: true }, ran: { killedAfterResult: true } })
})

it('keeps a completed answer when Claude hangs through the exit grace period', async () => {
  const output = 'progress\n' + JSON.stringify(answer) + '\n'
  const child = fakeChild()
  const run = runStep(request, [candidate], defaultExec)
  child.stdout.write(output.slice(0, 15))
  child.stdout.write(output.slice(15))
  vi.advanceTimersByTime(1_000)
  expect(child.kill).not.toHaveBeenCalled()
  child.stderr.write('cleanup')
  vi.advanceTimersByTime(1_000)
  expect(child.kill).toHaveBeenCalledWith('SIGKILL')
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
