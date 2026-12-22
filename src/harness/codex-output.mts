import { type Transcript, failedOutput } from './transcript.mts'
import { ExecError, StallError } from '../review/benchmark/exec.mts'
import type { Usage } from '../review/benchmark/usage.mts'
import { ReviewError } from '../review/finding.mts'
import type { CommandLocation } from './codex-context.mts'
import { cutInput } from './codex-cut.mts'
import { codexCommands, SEARCHERS, unwrapped } from './codex-commands.mts'
import { isObject, jsonEvents } from './json.mts'
import { skillsPrinted } from './skill-reads.mts'
import type { HarnessRun } from './types.mts'

type Events = Iterable<Record<string, unknown>>

/**
 * The message of the first `error` or `turn.failed` event after the last `turn.completed`,
 * undefined when there is none: an error that a later completed turn followed was recovered from.
 */
export function codexErrorMessage(events: Events): string | undefined {
  let failure: string | undefined
  for (const event of events) {
    if (event.type === 'turn.completed') failure = undefined
    if (event.type === 'error' && typeof event.message === 'string') failure ??= event.message
    if (
      event.type === 'turn.failed' &&
      isObject(event.error) &&
      typeof event.error.message === 'string'
    )
      failure ??= event.error.message
  }
  return failure
}

const OUTPUT_LIMIT = 300
/**
 * What a Codex run searched, loaded and ran. Codex reads files only through its shell, so its
 * commands are the only trace. File searches (`rg`, `grep`, `find`, `ls`) are the `searches`, as
 * the Claude harness reports Grep and Glob, distinct and in first-use order. `skills` are the
 * staged rule skills a command printed.
 */
export function codexTools(
  stdout: string | Transcript,
  where: CommandLocation,
  stagedSkills?: HarnessRun['stagedSkills'],
): {
  skills: string[]
  searches: string[]
  commands: string[]
  commandOutputBytes: number[]
  cutInput?: string[]
} {
  const searches = new Set<string>()
  const commands: string[] = []
  const commandOutputBytes: number[] = []
  const outputs: string[] = []
  for (const { command, exitCode, output } of codexCommands(jsonEvents(stdout))) {
    const inner = unwrapped(command)
    outputs.push(output)
    commandOutputBytes.push(Buffer.byteLength(output))
    commands.push(`exit ${exitCode ?? '?'}: ${inner}`)
    const [first = ''] = inner.split(/\s+/u)
    if (SEARCHERS.has(first)) searches.add(inner)
  }
  const cut = cutInput(jsonEvents(stdout), where)
  return {
    skills: skillsPrinted(outputs, stagedSkills),
    searches: [...searches],
    commands,
    commandOutputBytes,
    ...(cut.length > 0 ? { cutInput: cut } : {}),
  }
}

/** The commands that exited non-zero, one line each with the start of their output; empty when none failed. */
export function failedCommands(stdout: string | Transcript): string {
  const failures: string[] = []
  for (const { command, exitCode, output } of codexCommands(jsonEvents(stdout))) {
    if (exitCode === null || exitCode === 0) continue
    const text = output.trim().replaceAll('\n', ' ')
    const shown = text.length > OUTPUT_LIMIT ? `${text.slice(0, OUTPUT_LIMIT)}...` : text
    failures.push(`exit ${exitCode}: ${unwrapped(command)}${shown === '' ? '' : ` -> ${shown}`}`)
  }
  return failures.join('\n')
}

/** A rejected answer, keeping the usage of the turns that did complete. */
export class CodexAnswerError extends ReviewError {
  readonly usage: Usage | null
  /** The failed commands, shown with the message but never classified: a path may say `429`. */
  readonly commands: string

  constructor(message: string, usage: Usage | null, commands: string, options?: ErrorOptions) {
    super(message, options)
    this.usage = usage
    this.commands = commands
  }
}

/** The message followed by the failed commands of the run, when there were any. */
function withCommands(message: string, commands: string): string {
  return commands === '' ? message : `${message}\nFailed commands:\n${commands}`
}

/**
 * The answer in the file `-o` wrote. An error event that no completed turn followed, or a missing
 * or non-JSON answer, rejects with the usage the completed turns reported, null when none did.
 */
export function readCodexAnswer(
  stdout: string | Transcript,
  lastMessage: string,
  what: string,
  usage: Usage,
): unknown {
  const spent = usage.turns === 0 ? null : usage
  const commands = failedCommands(stdout)
  const failure = codexErrorMessage(jsonEvents(stdout))
  if (failure !== undefined) {
    throw new CodexAnswerError(`${what} failed: ${failure}`, spent, commands)
  }
  try {
    return JSON.parse(lastMessage)
  } catch (error) {
    throw new CodexAnswerError(`${what} did not reply with JSON.`, spent, commands, {
      cause: error,
    })
  }
}

/** The message to record for a failed run; a non-zero exit keeps the error event Codex printed. */
export function describeCodexFailure(error: unknown): { message: string; usage: Usage | null } {
  if (error instanceof CodexAnswerError) {
    return { message: withCommands(error.message, error.commands), usage: error.usage }
  }
  if (!(error instanceof ExecError)) {
    return { message: error instanceof Error ? error.message : String(error), usage: null }
  }
  const message = codexErrorMessage(jsonEvents(failedOutput(error)))
  const commands = failedCommands(failedOutput(error))
  if (message === undefined) return { message: withCommands(error.message, commands), usage: null }
  if (error instanceof StallError)
    return { message: withCommands(`${error.message}\n${message}`, commands), usage: null }
  const [first = ''] = error.message.split('\n')
  return { message: withCommands(`${first}: ${message}`, commands), usage: null }
}
