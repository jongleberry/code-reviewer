import { describe, expect, it } from 'vitest'

import { ExecError } from '../review/benchmark/exec.mts'
import { failedCommands } from './failure-commands.mts'

describe('failedCommands', () => {
  const call = {
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' }, id: 'b' }] },
  }

  it('reads the calls of an exit that was not wrapped in a step failure', () => {
    const error = new ExecError('claude exited with 1', 1, JSON.stringify(call), null)
    expect(failedCommands(error)).toEqual(['no result: ls'])
  })

  it('lists none for a failure that is not a Claude exit', () => {
    expect(failedCommands(new Error('boom'))).toEqual([])
  })
})
