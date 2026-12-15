import { type Transcript, failedOutput } from './transcript.mts'
import { ExecError, StallError } from '../review/benchmark/exec.mts'
import type { Usage } from '../review/benchmark/usage.mts'
import { ReviewError } from '../review/finding.mts'
import { suppliedInPrompt, type CommandLocation } from './codex-context.mts'
import { CUT_MARKER, readPaths, reviewInputCut } from './codex-reads.mts'
import { isObject, jsonEvents } from './json.mts'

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

const SEARCHERS = new Set(['rg', 'grep', 'egrep', 'fgrep', 'find', 'fd', 'ag', 'ls', 'tree'])
const SHELL_WRAPPER = /^(?:(?:\/bin\/)?(?:bash|sh)|\/bin\/zsh) -l?c /u
const PRINTS_FILE =
  /(?:^|[;&|\n]\s*|-exec(?:dir)?\s+)(?:(?:do|then)\s+|xargs\s+(?:-\S+\s+(?:\d+\s+)?)*)?(?:cat|sed|head|tail|nl)\b/u
const OUTPUT_LIMIT = 300

type Command = { command: string; exitCode: number | null; output: string }

/** The `command_execution` items Codex finished, in order. */
function* codexCommands(events: Events): Generator<Command> {
  for (const event of events) {
    const item = event.item
    if (event.type !== 'item.completed' || !isObject(item)) continue
    if (item.type !== 'command_execution' || typeof item.command !== 'string') continue
    const exitCode = typeof item.exit_code === 'number' ? item.exit_code : null
    const output = typeof item.aggregated_output === 'string' ? item.aggregated_output : ''
    yield { command: item.command, exitCode, output }
  }
}

/** The command a shell wrapper runs: Codex reports `/bin/bash -lc "sed -n 1,9p a.ts"`. */
function unwrapped(command: string): string {
  const wrapper = SHELL_WRAPPER.exec(command)?.[0]
  if (wrapper === undefined) return command
  const inner = command.slice(wrapper.length).trim()
  const quote = inner[0]
  const quoted = (quote === '"' || quote === "'") && inner.endsWith(quote) && inner.length > 1
  return quoted ? inner.slice(1, -1) : inner
}

/**
 * What a Codex run searched and read, distinct and in first-use order. Codex reads files only
 * through its shell, so its commands are the only trace. File searches (`rg`, `grep`, `find`, `ls`)
 * are the `searches`, as the Claude harness reports Grep and Glob. `reads` are the files a command
 * of the few exact forms in `readPaths` read, exited 0 and printed what the file holds: a file in the checkout (`cwd`) is
 * named relative to it, one in `addDirs` (the run directory, which holds the patches) by its
 * absolute path, and any other is left out. A command that is not clear counts nothing, so a missed
 * read only makes the coverage pass run more.
 */
export function codexTools(
  stdout: string | Transcript,
  where: CommandLocation,
): {
  reads: string[]
  searches: string[]
  commands: string[]
  commandOutputBytes: number[]
  commandOutputCutMarker: boolean[]
  truncatedReviewInput?: true
} {
  let truncatedReviewInput = false
  const reads = new Set<string>()
  const searches = new Set<string>()
  const commands: string[] = []
  const commandOutputBytes: number[] = []
  const commandOutputCutMarker: boolean[] = []
  for (const { command, exitCode, output } of codexCommands(jsonEvents(stdout))) {
    const inner = unwrapped(command)
    const bytes = Buffer.byteLength(output)
    const marker = CUT_MARKER.test(output)
    commandOutputCutMarker.push(marker)
    commandOutputBytes.push(bytes)
    commands.push(`exit ${exitCode ?? '?'}: ${inner}`)
    const [first = ''] = inner.split(/\s+/u)
    const search = SEARCHERS.has(first)
    if (search) searches.add(inner)
    if (!search || PRINTS_FILE.test(inner)) {
      const read = exitCode === 0 ? readPaths(inner, output, where) : undefined
      for (const path of read?.paths ?? []) reads.add(path)
      if (!marker && read && !read.truncated && suppliedInPrompt(where, read.paths, output))
        continue
      if (reviewInputCut(inner, marker, bytes, read?.truncated, where)) {
        truncatedReviewInput = true
      }
    }
  }
  return {
    reads: [...reads],
    searches: [...searches],
    commands,
    commandOutputBytes,
    commandOutputCutMarker,
    ...(truncatedReviewInput ? { truncatedReviewInput } : {}),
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
