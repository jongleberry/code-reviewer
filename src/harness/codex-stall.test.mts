import { expect, it } from 'vitest'

import { commandIdleDetector } from './codex-stall.mts'
import { harness } from './codex.mts'
import { fakeExec, request } from './codex-fake-io.mts'

it('watches for silence after a completed command only when asked', async () => {
  const exec = fakeExec('{"answer":4}')
  await harness.run(request({ codexCommandIdleMs: 120_000 }), exec)
  const watch = exec.mock.calls[0]?.[2]?.stallAfterCompleted
  expect(watch?.ms).toBe(120_000)
  expect(
    watch?.completed('{"type":"item.completed","item":{"type":"command_execution","exit_code":1}}'),
  ).toBe(true)
  for (const line of [
    '{"type":"item.started","item":{"type":"command_execution"}}',
    '{"type":"item.completed","item":{"type":"agent_message"}}',
    'command_execution not json',
    '[1]',
    '{"type":"item.updated","item":{"id":"item_1","type":"command_execution"}}',
    '{"type":"turn.started"}',
  ]) {
    expect(watch?.completed(line)).toBe(false)
  }
  const plain = fakeExec('{"answer":4}')
  await harness.run(request(), plain)
  expect(plain.mock.calls[0]?.[2]).not.toHaveProperty('stallAfterCompleted')
})

const event = (type: string, id: string, item = 'command_execution') =>
  JSON.stringify({ type, item: { id, type: item } })

it('is idle only when no other item is still running', () => {
  const completed = commandIdleDetector()
  expect(completed(event('item.started', 'item_1'))).toBe(false)
  expect(completed(event('item.started', 'item_2'))).toBe(false)
  // item_1 is still running, so the silence that follows is not a dead stream.
  expect(completed(event('item.completed', 'item_2'))).toBe(false)
  expect(completed(event('item.completed', 'item_1'))).toBe(true)
})

it('keeps each step its own state', () => {
  const first = commandIdleDetector()
  first(event('item.started', 'item_1'))
  expect(commandIdleDetector()(event('item.completed', 'item_2'))).toBe(true)
})

it('is not held off by a plan item that stays open until the turn ends', () => {
  const completed = commandIdleDetector()
  expect(completed(event('item.started', 'plan', 'todo_list'))).toBe(false)
  expect(completed(event('item.started', 'item_1'))).toBe(false)
  expect(completed(event('item.completed', 'item_1'))).toBe(true)
})

it('is held off by any running work item', () => {
  for (const item of ['mcp_tool_call', 'file_change', 'web_search']) {
    const completed = commandIdleDetector()
    completed(event('item.started', 'work', item))
    expect(completed(event('item.completed', 'item_1'))).toBe(false)
    completed(event('item.completed', 'work', item))
    expect(completed(event('item.completed', 'item_2'))).toBe(true)
  }
})

it('is idle when the tool call that ran the commands completes after them', () => {
  const completed = commandIdleDetector()
  completed(event('item.started', 'call', 'tool_call'))
  completed(event('item.started', 'item_1'))
  // The call can still start another command.
  expect(completed(event('item.completed', 'item_1'))).toBe(false)
  expect(completed(event('item.completed', 'call', 'tool_call'))).toBe(true)
})
