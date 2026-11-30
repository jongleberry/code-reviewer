import { describe, expect, it, vi } from 'vitest'

import { harness as agy } from './agy.mts'
import { harness as grok } from './grok.mts'
import { harness as opencode } from './opencode.mts'
import { READ_ONLY, type Harness, type HarnessRun } from './types.mts'

const request: HarnessRun = {
  prompt: 'P',
  label: 'Step',
  model: 'm',
  maxTurns: 4,
  schema: { type: 'object' },
  can: READ_ONLY,
  stallTimeoutMs: 90_000,
  transcript: true,
}

describe.each([
  ['agy', agy],
  ['grok', grok],
  ['opencode', opencode],
] as const)('%s harness', (_name, harness: Harness) => {
  it('never gets a stall timeout: it prints only when the step ends, so a slow healthy run would be killed', async () => {
    const exec = vi.fn(async (_command: string, _args: string[], _options?: object) => '{}')
    await harness.run(request, exec).catch(() => undefined)
    const options = exec.mock.calls[0]?.[2] as object | undefined
    expect(options ?? {}).not.toHaveProperty('stallTimeoutMs')
  })
})
