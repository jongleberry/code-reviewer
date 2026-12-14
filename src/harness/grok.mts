import { assertGrokCan, GROK_ENV, grokArgs } from './grok-args.mts'
import { describeGrokFailure, readGrokResult } from './grok-output.mts'
import type { Harness, HarnessResult, HarnessRun } from './types.mts'

const BINARY = 'grok'

export const harness: Harness = {
  name: 'grok',
  readToolsOnly: true,
  offline: true,
  assertCan: assertGrokCan,
  async run(request: HarnessRun, exec): Promise<HarnessResult> {
    assertGrokCan(request)
    const stdout = await exec(BINARY, grokArgs(request), {
      ...(request.cwd === undefined ? {} : { cwd: request.cwd }),
      ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
      env: { ...request.env, ...GROK_ENV },
    })
    return readGrokResult(stdout, request.label)
  },
  describeFailure: describeGrokFailure,
  // No rate-limit or auth error from Grok has been captured, so nothing is retried on a guess.
  classifyFailure: () => ({ kind: 'other' }),
}
