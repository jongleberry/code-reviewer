import { describe, expect, it, vi } from 'vitest'

import { ExecError, type Exec } from '../review/benchmark/exec.mts'
import { HungCommandsError, hungCommands } from './codex-hung.mts'
import { harness } from './codex.mts'
import { fakeExec, fixture, request } from './codex-fake-io.mts'
import { harnessFailureKind } from './failure-kind.mts'

const command = (type: 'started' | 'completed', id: number) =>
  JSON.stringify({ type: `item.${type}`, item: { id: `item_${id}`, type: 'command_execution' } })

/** A finished command with its exit code, as Codex records it. */
const exited = (id: number, exit_code: number) =>
  JSON.stringify({
    type: 'item.completed',
    item: {
      id: `item_${id}`,
      type: 'command_execution',
      status: exit_code === 0 ? 'completed' : 'failed',
      exit_code,
    },
  })

/** `total` commands: `left` never complete, `stopped` end with `code`, the rest succeed. */
const interrupted = (total: number, stopped: number, left = 0, code = 130) => {
  const ids = [...Array(total).keys()]
  return [
    ...ids.map((id) => command('started', id)),
    ...ids.slice(0, total - left).map((id) => exited(id, id < stopped ? code : 0)),
    fixture('codex-ok.jsonl'),
  ].join('\n')
}

/** A turn that started `total` commands and completed all but the last `hung`. */
const stream = (total: number, hung: number) => {
  const ids = [...Array(total).keys()]
  return [
    ...ids.map((id) => command('started', id)),
    ...ids.slice(0, total - hung).map((id) => command('completed', id)),
    fixture('codex-ok.jsonl'),
  ].join('\n')
}

describe('hungCommands', () => {
  it.each([
    [6, 6],
    [5, 3],
    [31, 7],
    [15, 3],
  ])('flags %i commands of which %i never completed', (total, hung) => {
    expect(hungCommands(stream(total, hung))).toEqual({ hung, started: total })
  })

  it.each([
    ['every command completed', 6, 0],
    ['the last command was left running', 43, 1],
    ['two were left running', 2, 2],
    ['a few hung in a long run', 16, 3],
  ])('passes a run where %s', (_name, total, hung) => {
    expect(hungCommands(stream(total, hung))).toBeUndefined()
  })

  it.each([
    ['most were interrupted', 35, 30, 1, 31],
    ['all of a few were interrupted', 3, 3, 0, 3],
    ['just over half were interrupted', 9, 5, 0, 5],
    ['enough were left running, beside interrupted ones', 10, 1, 3, 4],
  ])('flags a run where %s', (_name, total, stopped, left, hung) => {
    expect(hungCommands(interrupted(total, stopped, left))).toEqual({ hung, started: total })
  })

  it.each([
    ['the model stopped one long command', 4, 1, 130],
    ['every command of a short run of two was stopped', 2, 2, 130],
    ['the model stopped a batch and read on', 52, 24, 130],
    ['exactly half were interrupted', 8, 4, 130],
    ['commands failed for their own reasons', 6, 6, 1],
  ])('passes a run where %s', (_name, total, stopped, code) => {
    expect(hungCommands(interrupted(total, stopped, 0, code))).toBeUndefined()
  })

  it('counts only commands, and a completion with no start is not hung', () => {
    const other = ['tool_call', 'todo_list', 'web_search'].map((type, id) =>
      JSON.stringify({ type: 'item.started', item: { id, type } }),
    )
    const completedOnly = [1, 2, 3].map((id) => command('completed', id))
    const updated = JSON.stringify({ type: 'item.updated', item: { type: 'command_execution' } })
    expect(
      hungCommands([...other, ...completedOnly, updated, '[1]', 'x'].join('\n')),
    ).toBeUndefined()
  })
})

describe('the Codex adapter', () => {
  it('rejects the answer of a run whose commands hung, keeping its usage', async () => {
    const exec = fakeExec('{"answer":4}', stream(6, 6))
    const error = await harness.run(request(), exec).catch((thrown: unknown) => thrown)

    expect(error).toBeInstanceOf(HungCommandsError)
    expect(harness.describeFailure(error)).toMatchObject({
      message: 'Step failed: 6 of 6 shell commands never completed or were interrupted.',
      usage: { turns: 1 },
    })
  })

  const rejected = async (answer: string | undefined, stdout: string) =>
    harness.run(request(), fakeExec(answer, stdout)).catch((thrown: unknown) => thrown)
  const errorEvent = (message: string) => JSON.stringify({ type: 'error', message })

  it.each([
    ['an empty last message', ''],
    ['no last message', undefined],
    ['a last message that is not JSON', 'Sorry'],
  ])('reports hung commands, not %s', async (_name, answer) => {
    const error = await rejected(answer, stream(6, 6))

    expect(error).toBeInstanceOf(HungCommandsError)
    expect(harness.describeFailure(error).usage).toMatchObject({ turns: 1 })
  })

  it('rejects the answer of a run whose commands were mostly interrupted', async () => {
    const error = await rejected('{"answer":4}', interrupted(35, 30, 1))

    expect(error).toBeInstanceOf(HungCommandsError)
    expect(harnessFailureKind(error, harness.classifyFailure(error))).toBe('timeout')
  })

  it('reports no usage for a hung run with no completed turn', async () => {
    const hung = [1, 2, 3].map((id) => command('started', id)).join('\n')
    const error = await rejected('', hung)

    expect(error).toBeInstanceOf(HungCommandsError)
    expect(harness.describeFailure(error).usage).toBeNull()
  })

  it.each([
    ['usage limit reached', 'rate_limited'],
    ['429 too many requests', 'rate_limited'],
    ['401 unauthorized', 'auth'],
  ])('keeps the classification of "%s" after hung commands', async (message, kind) => {
    const error = await rejected('', `${stream(6, 6)}\n${errorEvent(message)}`)

    expect(error).not.toBeInstanceOf(HungCommandsError)
    expect(harness.classifyFailure(error).kind).toBe(kind)
  })

  it('reports hung commands for a process that then exited non-zero', async () => {
    const exit = new ExecError('codex exited with 1', 1, stream(6, 6), {})
    const exec = vi.fn<Exec>(async (_command, args) => {
      if (args.includes('-o')) throw exit
      return ''
    })
    const error = await harness.run(request(), exec).catch((thrown: unknown) => thrown)

    expect(error).toBeInstanceOf(HungCommandsError)
    expect(harnessFailureKind(error, harness.classifyFailure(error))).toBe('timeout')
  })

  it.each([
    ['no command hung', stream(6, 0), {}],
    ['the run deadline killed it, already a timeout', stream(6, 6), { killed: true }],
    ['a usage limit ended it', `${stream(6, 6)}\nx`, {}],
  ])('keeps the process error when %s', async (name, stdout, cause) => {
    const limited = name.startsWith('a usage limit')
    const exit = new ExecError(limited ? 'usage limit' : 'codex exited with 1', 1, stdout, cause)
    const exec = vi.fn<Exec>(async (_command, args) => {
      if (args.includes('-o')) throw exit
      return ''
    })

    await expect(harness.run(request(), exec)).rejects.toBe(exit)
  })

  it('classifies the failure as a timeout, whatever its counts read as', () => {
    const error = new HungCommandsError('Step', 429, 500, null)
    const failure = harness.classifyFailure(error)

    expect(failure).toEqual({ kind: 'other' })
    expect(harnessFailureKind(error, failure)).toBe('timeout')
  })
})
