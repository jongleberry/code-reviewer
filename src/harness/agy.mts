import { document, modelOutput } from './transcript.mts'
import { gitStep } from './git-step.mts'
import { agyArgs, assertAgyCan } from './agy-args.mts'
import { describeAgyFailure, readAgyResult } from './agy-output.mts'
import type { FailureClass, Harness, HarnessResult, HarnessRun } from './types.mts'

const BINARY = 'agy'
const NOT_LOGGED_IN = 'not logged into Antigravity'

export const harness: Harness = {
  name: 'agy',
  readToolsOnly: true,
  assertCan: assertAgyCan,
  async run(request: HarnessRun, exec): Promise<HarnessResult> {
    assertAgyCan(request)
    using git = gitStep(request)
    return await modelOutput(
      exec,
      request.label,
      BINARY,
      agyArgs(request, git),
      {
        ...(request.cwd === undefined ? {} : { cwd: request.cwd }),
        ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
        ...(request.env === undefined ? {} : { env: request.env }),
      },
      (source) => readAgyResult(document(source), request.label, request.model),
    )
  },
  describeFailure: describeAgyFailure,
  classifyFailure,
}

/** Only agy's sign-in message has been captured; nothing else is classified on a guess. */
function classifyFailure(error: unknown): FailureClass {
  return error instanceof Error && error.message.includes(NOT_LOGGED_IN)
    ? { kind: 'auth' }
    : { kind: 'other' }
}
