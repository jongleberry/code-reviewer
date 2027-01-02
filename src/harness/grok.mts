import { document, modelOutput } from './transcript.mts'
import { assertGrokCan, GROK_ENV, grokArgs } from './grok-args.mts'
import { describeGrokFailure, readGrokResult, refusesSchema } from './grok-output.mts'
import type { Harness, HarnessResult, HarnessRun } from './types.mts'

const BINARY = 'grok'

export const harness: Harness = {
  name: 'grok',
  readToolsOnly: true,
  offline: true,
  assertCan: assertGrokCan,
  async run(request: HarnessRun, exec): Promise<HarnessResult> {
    assertGrokCan(request)
    const run = (args: string[]) =>
      modelOutput(
        exec,
        request.label,
        BINARY,
        args,
        {
          ...(request.cwd === undefined ? {} : { cwd: request.cwd }),
          ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
          env: { ...request.env, ...GROK_ENV },
        },
        (source) => readGrokResult(document(source), request.label),
      )
    try {
      return await run(grokArgs(request))
    } catch (error) {
      // Grok refuses the flag before it calls a model, so the second run repeats no work.
      if (!refusesSchema(error)) throw error
      return await run(grokArgs(request, 'cursor'))
    }
  },
  describeFailure: describeGrokFailure,
  // No rate-limit or auth error from Grok has been captured, so nothing is retried on a guess.
  classifyFailure: () => ({ kind: 'other' }),
}
