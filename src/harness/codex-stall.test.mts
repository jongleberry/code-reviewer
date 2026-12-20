import { expect, it } from 'vitest'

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
  ]) {
    expect(watch?.completed(line)).toBe(false)
  }
  const plain = fakeExec('{"answer":4}')
  await harness.run(request(), plain)
  expect(plain.mock.calls[0]?.[2]).not.toHaveProperty('stallAfterCompleted')
})
