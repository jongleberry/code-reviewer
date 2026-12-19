import { describe, expect, it } from 'vitest'

import { failedCommands } from '../../harness/failure-commands.mts'
import { StepFailure } from '../../harness/runner.mts'
import { ExecError } from './exec.mts'
import { runInGroups } from './group-merge.mts'
import type { PillarOutput } from '../run/pillar-output.mts'
import type { Usage } from './usage.mts'

const usage: Usage = {
  costUsd: 1,
  turns: 1,
  durationMs: 1,
  inputTokens: 1,
  outputTokens: 1,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  byModel: {},
}
const output = (commands?: string[]): PillarOutput => ({
  findings: [],
  friction: [],
  skills: [],
  reads: [],
  searches: [],
  ...(commands === undefined ? {} : { commands }),
  usage,
})
const turnCap = new ExecError(
  'claude exited with 1',
  1,
  JSON.stringify({
    type: 'assistant',
    message: {
      content: [{ type: 'tool_use', name: 'Bash', input: { command: 'git log -S b' }, id: 'b' }],
    },
  }),
  null,
)

describe('runInGroups failure', () => {
  const failAt = (second: unknown) =>
    runInGroups(['a', 'b'], async (item) => {
      if (item === 'b') throw second
      return output(['git log -S retry'])
    }).catch((error: unknown) => error)

  it('keeps the finished group commands, then the failing group, in run order', async () => {
    const error = await failAt(turnCap)
    expect(error).toBeInstanceOf(StepFailure)
    expect(failedCommands(error)).toEqual(['git log -S retry', 'no result: git log -S b'])
  })

  it('keeps the earlier commands when the failing group lists none', async () => {
    expect(failedCommands(await failAt(new Error('boom')))).toEqual(['git log -S retry'])
  })

  it('lists none when no group recorded commands', async () => {
    const error = await runInGroups(['a', 'b'], async (item) => {
      if (item === 'b') throw new Error('boom')
      return output()
    }).catch((caught: unknown) => caught)
    expect(failedCommands(error)).toEqual([])
  })

  it('leaves a single group failure as the step raised it', async () => {
    const error = await runInGroups(['a'], async () => {
      throw turnCap
    }).catch((caught: unknown) => caught)
    expect(error).toBe(turnCap)
    expect(failedCommands(error)).toEqual(['no result: git log -S b'])
  })
})
