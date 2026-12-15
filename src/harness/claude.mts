import { document, modelOutput } from './transcript.mts'
import { gitStep } from './git-step.mts'
import { claudeArgs } from './claude-args.mts'
import { finalResultDetector, readResult, readTranscript } from './claude-stream.mts'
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
    using git = gitStep(request)
    let killedAfterResult = false
    const options = {
      isFinal: finalResultDetector(),
      onKillAfterResult: () => {
        killedAfterResult = true
      },
      ...(request.cwd === undefined ? {} : { cwd: request.cwd }),
      ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
      // Only the stream-json output (`transcript`) writes while the step works; `json` prints at the end.
      ...(request.stallTimeoutMs === undefined || request.transcript !== true
        ? {}
        : { stallTimeoutMs: request.stallTimeoutMs }),
      ...(request.env === undefined ? {} : { env: request.env }),
    }
    const args = claudeArgs(request, git)
    const result = await modelOutput(exec, request.label, BINARY, args, options, (stdout) =>
      request.transcript === true
        ? readTranscript(stdout, request.label)
        : readResult(document(stdout)),
    )
    return killedAfterResult ? { ...result, killedAfterResult } : result
  },
  describeFailure,
  classifyFailure,
}
