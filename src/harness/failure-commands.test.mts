import { describe, expect, it } from 'vitest'

import { ExecError } from '../review/benchmark/exec.mts'
import { StepFailure } from './runner.mts'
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

  it('unwraps a failure a grouped run wrapped again', () => {
    const exit = new ExecError('claude exited with 1', 1, JSON.stringify(call), null)
    const ran = { harness: 'claude', model: 'm', waitedMs: 0 }
    const step = new StepFailure('failed', null, ran, exit)
    expect(failedCommands(new StepFailure('failed', null, ran, step))).toEqual(['no result: ls'])
  })

  it('lists none for a failure that is not a Claude exit', () => {
    expect(failedCommands(new Error('boom'))).toEqual([])
  })
})
