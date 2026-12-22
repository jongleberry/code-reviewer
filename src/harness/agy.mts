import { isObject, jsonEvents } from './json.mts'
import { document, modelOutput } from './transcript.mts'
import { gitStep } from './git-step.mts'
import { agyArgs, assertAgyCan } from './agy-args.mts'
import { describeAgyFailure, missingAgyResult, readAgyResult } from './agy-output.mts'
import { skillAt, skillsPrinted } from './skill-reads.mts'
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
      (source) => {
        if (!request.transcript || !request.stagedSkills)
          return readAgyResult(document(source), request.label, request.model)
        const skills = new Set<string>()
        const outputs: string[] = []
        let answer
        let events = 0
        for (const event of jsonEvents(source)) {
          if (typeof event.event === 'string') events += 1
          if (event.event === 'result') answer = event.result
          const step = event.step_update
          if (
            event.event !== 'step_update' ||
            !isObject(step) ||
            step.step_type !== 'tool' ||
            step.state !== 'DONE' ||
            step.error
          )
            continue
          const tool = step.tool_info
          if (!isObject(tool) || !isObject(tool.parameters)) continue
          const { CommandLine, Path } = tool.parameters
          if (tool.name === 'view_file' && typeof Path === 'string') {
            const skill = skillAt(Path, request)
            if (skill !== undefined) skills.add(skill)
          }
          if (
            tool.name === 'run_command' &&
            typeof CommandLine === 'string' &&
            typeof tool.output === 'string'
          )
            outputs.push(tool.output)
        }
        if (answer === undefined && events > 0) throw missingAgyResult(request.label, events)
        return {
          ...readAgyResult(JSON.stringify(answer) ?? '', request.label, request.model),
          skills: [...new Set([...skills, ...skillsPrinted(outputs, request.stagedSkills)])],
        }
      },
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
