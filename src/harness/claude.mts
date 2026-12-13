import { claudeArgs } from './claude-args.mts'
import { isFinalResult, readResult, readTranscript } from './claude-stream.mts'
import { classifyFailure } from './claude-classify.mts'
import { describeFailure } from './claude-usage.mts'
import type { Harness, HarnessResult, HarnessRun } from './types.mts'

const BINARY = 'claude'

/** Claude Code, run headless with `claude -p`. */
export const harness: Harness = {
  name: 'claude',
  recordsReads: true,
  takesSystem: true,
  async run(request: HarnessRun, exec): Promise<HarnessResult> {
    let killedAfterResult = false
    const options = {
      ...(request.transcript === true
        ? {
            isFinal: isFinalResult,
            onKillAfterResult: () => {
              killedAfterResult = true
            },
          }
        : {}),
      ...(request.cwd === undefined ? {} : { cwd: request.cwd }),
      ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
      // Only the stream-json output (`transcript`) writes while the step works; `json` prints at the end.
      ...(request.stallTimeoutMs === undefined || request.transcript !== true
        ? {}
        : { stallTimeoutMs: request.stallTimeoutMs }),
      ...(request.env === undefined ? {} : { env: request.env }),
    }
    const args = claudeArgs(request)
    const stdout =
      Object.keys(options).length === 0
        ? await exec(BINARY, args)
        : await exec(BINARY, args, options)
    if (request.transcript !== true) return readResult(stdout)
    const result = readTranscript(stdout, request.label)
    return killedAfterResult ? { ...result, killedAfterResult } : result
  },
  describeFailure,
  classifyFailure,
}
