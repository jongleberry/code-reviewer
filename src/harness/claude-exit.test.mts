import fs from 'node:fs'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { defaultExec, StallError } from '../review/benchmark/exec.mts'
import { IncompleteRun } from './claude-usage.mts'
import { runStep } from './runner.mts'
import { READ_ONLY } from './types.mts'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn,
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
  const exit = () => {
    child.exitCode = 0
    child.emit('close', 0, null)
  }
  const kill = vi.fn((signal = 'SIGTERM') => {
    child.killed = true
    if (ignoreTerm && signal === 'SIGTERM') return true
    child.exitCode = code ?? null
    child.signalCode = code === undefined ? signal : null
    child.emit('close', child.exitCode, child.signalCode)
    return true
  })
  const child = Object.assign(new EventEmitter(), {
    stdout,
    stderr,
    kill,
    killed: false,
    exitCode: null as number | null,
    signalCode: null as string | null,
  })
  spawn.mockReturnValueOnce(child)
  return { stdout, stderr, kill, exit }
}

// Flush real disk I/O before jumping the model clock past the stall deadline.
function transcriptWrites() {
  const stream = vi.spyOn(fs, 'createWriteStream')
  return async () => {
    const output = stream.mock.results[0]?.value as fs.WriteStream
    await vi.waitFor(() => expect(output.writableLength).toBe(0))
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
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
])('reports a stall without retrying after %s', async (_, output) => {
  const first = fakeChild()
  const flush = transcriptWrites()
  const failure = expect(runStep(request, [candidate], defaultExec)).rejects.toMatchObject({
    cause: expect.any(StallError),
    ran: { failure: 'timeout' },
  })
  first.stdout.write(output)
  await flush()
  await vi.advanceTimersByTimeAsync(90_000)
  await failure
  expect(spawn).toHaveBeenCalledOnce()
  expect(first.kill).toHaveBeenCalledOnce()
})

it('keeps the stall context when the final event reports a usage limit', async () => {
  const child = fakeChild()
  const flush = transcriptWrites()
  const failure = expect(runStep(request, [candidate], defaultExec)).rejects.toMatchObject({
    message:
      'Step: claude stalled: no output for 90 seconds\nlast complete event: result (usage_limit_reached)\nclaude usage limit reached',
  })
  child.stdout.write(
    JSON.stringify({ type: 'result', is_error: true, api_error: 'usage_limit_reached' }),
  )
  await flush()
  await vi.advanceTimersByTimeAsync(90_000)
  await failure
})

it('reports unmatched calls and the last complete event before a torn line', async () => {
  const child = fakeChild()
  const flush = transcriptWrites()
  const failure = expect(runStep(request, [candidate], defaultExec)).rejects.toMatchObject({
    message:
      'Step: claude stalled: no output for 90 seconds\nlast complete event: user\npending tool: Bash cat src/a.ts\npending tool: Read src/b.ts',
  })
  child.stdout.write(
    JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          { type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'cat src/a.ts' } },
          { type: 'tool_use', id: 'b', name: 'Read', input: { file_path: 'src/b.ts' } },
          { type: 'tool_use', id: 'c', name: 'Agent', input: { description: 'finished' } },
        ],
      },
    }) + '\n',
  )
  child.stdout.write(
    JSON.stringify({
      type: 'user',
      message: {
        content: [
          { type: 'tool_result', tool_use_id: 'c', is_error: true, content: 'x'.repeat(900) },
        ],
      },
    }) + '\n{"type":"partial',
  )
  await flush()
  await vi.advanceTimersByTimeAsync(90_000)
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
  const flush = transcriptWrites()
  const child = fakeChild()
  const run = runStep(request, [candidate], defaultExec)
  child.stdout.write(JSON.stringify(answer) + '\n')
  child.stderr.write('working')
  await flush()
  vi.advanceTimersByTime(30_000)
  expect(child.kill).not.toHaveBeenCalled()
  vi.advanceTimersByTime(60_000)
  expect(child.kill.mock.calls).toEqual([[]])
  await expect(run).rejects.toMatchObject({ cause: expect.any(StallError) })
  expect(spawn).toHaveBeenCalledOnce()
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

const dispatch = {
  type: 'assistant',
  message: {
    content: [{ type: 'tool_use', name: 'Agent', id: 'a', input: { run_in_background: true } }],
  },
}
const launch = {
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: 'a' }] },
  tool_use_result: { status: 'async_launched', agentId: 'task' },
}
const completed = {
  type: 'system',
  subtype: 'task_notification',
  task_id: 'task',
  status: 'completed',
}
const lines = (...events: object[]) => events.map((event) => JSON.stringify(event) + '\n').join('')

it('reports a deadline during a background agent as a timeout', async () => {
  const child = fakeChild()
  const run = runStep(request, [candidate], defaultExec)
  child.stdout.write(lines(dispatch, launch, { ...completed, task_id: 'other' }, answer))
  child.kill()
  await expect(run).rejects.toMatchObject({ ran: { failure: 'timeout' } })
})

it('waits past grace for the background task and keeps only the later answer', async () => {
  const child = fakeChild()
  const run = runStep(request, [candidate], defaultExec)
  const output = lines(dispatch, launch, answer)
  child.stdout.write(output.slice(0, 12))
  child.stdout.write(output.slice(12))
  vi.advanceTimersByTime(31_000)
  expect(child.kill).not.toHaveBeenCalled()
  child.stdout.write(lines(completed, { ...answer, structured_output: { ok: false } }))
  vi.advanceTimersByTime(30_000)
  expect(await run).toMatchObject({ structured: { ok: false }, ran: { killedAfterResult: true } })
})

it('rejects a clean exit when the only answer preceded agent completion', async () => {
  const child = fakeChild()
  const run = runStep(request, [candidate], defaultExec)
  child.stdout.write(lines(dispatch, launch, { ...answer, total_cost_usd: 0.42 }, completed))
  child.exit()
  await expect(run).rejects.toMatchObject({
    cause: expect.any(IncompleteRun),
    usage: { costUsd: 0.42, outputTokens: 3 },
  })
})

it('tracks an implicit background launch until its tool ID completes', async () => {
  const child = fakeChild()
  const run = runStep(request, [candidate], defaultExec)
  const agent = { type: 'tool_use', name: 'Agent', id: 'a' }
  child.stdout.write(
    lines(
      { type: 'assistant', message: { content: [agent] } },
      { ...launch, tool_use_result: { status: 'async_launched' } },
      answer,
    ),
  )
  vi.advanceTimersByTime(31_000)
  expect(child.kill).not.toHaveBeenCalled()
  child.stdout.write(lines({ ...completed, tool_use_id: 'a' }, answer))
  child.exit()
  expect((await run).structured).toEqual({ ok: true })
})

it('accepts synchronous completion when background execution was requested', async () => {
  const child = fakeChild()
  const run = runStep(request, [candidate], defaultExec)
  child.stdout.write(
    lines(dispatch, { ...launch, tool_use_result: { status: 'completed' } }, answer),
  )
  vi.advanceTimersByTime(30_000)
  expect(await run).toMatchObject({ structured: { ok: true }, ran: { killedAfterResult: true } })
})
