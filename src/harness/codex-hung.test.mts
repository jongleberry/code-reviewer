import { describe, expect, it } from 'vitest'

import { HungCommandsError, hungCommands } from './codex-hung.mts'
import { harness } from './codex.mts'
import { fakeExec, fixture, request } from './codex-fake-io.mts'
import { harnessFailureKind } from './failure-kind.mts'

const command = (type: 'started' | 'completed', id: number) =>
  JSON.stringify({ type: `item.${type}`, item: { id: `item_${id}`, type: 'command_execution' } })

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
      message: 'Step failed: 6 of 6 shell commands never completed.',
      usage: { turns: 1 },
    })
  })

  it('classifies the failure as a timeout, whatever its counts read as', () => {
    const error = new HungCommandsError('Step', 429, 500, null)
    const failure = harness.classifyFailure(error)

    expect(failure).toEqual({ kind: 'other' })
    expect(harnessFailureKind(error, failure)).toBe('timeout')
  })
})
