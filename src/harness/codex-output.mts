import { resolve } from 'node:path'

import { ExecError } from '../review/benchmark/exec.mts'
import type { Usage } from '../review/benchmark/usage.mts'
import { ReviewError } from '../review/finding.mts'
import { readPaths } from './codex-reads.mts'
import { isObject, jsonEvents } from './json.mts'

type Events = Record<string, unknown>[]

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0

/** Usage summed over every `turn.completed` event; a turn is one such event. Codex reports no cost. */
export function codexUsage(stdout: string, model: string): Usage {
  const turns = jsonEvents(stdout).filter((event) => event.type === 'turn.completed')
  const tokens = turns.map((event) => (isObject(event.usage) ? event.usage : {}))
  const sum = (key: string) => tokens.reduce((total, entry) => total + count(entry[key]), 0)
  const reported = tokens.some((entry) => 'cache_write_input_tokens' in entry)
  const used = {
    inputTokens: sum('input_tokens'),
    outputTokens: sum('output_tokens'),
    cacheReadTokens: sum('cached_input_tokens'),
    cacheCreationTokens: reported ? sum('cache_write_input_tokens') : null,
    costUsd: null,
  }
  return { ...used, turns: turns.length, durationMs: null, byModel: { [model]: used } }
}

/**
 * The message of the first `error` or `turn.failed` event after the last `turn.completed`,
 * undefined when there is none: an error that a later completed turn followed was recovered from.
 */
export function codexErrorMessage(events: Events): string | undefined {
  const done = events.findLastIndex((event) => event.type === 'turn.completed')
  for (const event of events.slice(done + 1)) {
    if (event.type === 'error' && typeof event.message === 'string') return event.message
    if (event.type === 'turn.failed' && isObject(event.error)) {
      if (typeof event.error.message === 'string') return event.error.message
    }
  }
  return undefined
}

const SEARCHERS = new Set(['rg', 'grep', 'egrep', 'fgrep', 'find', 'fd', 'ag', 'ls', 'tree'])
const SHELL_WRAPPERS = ['/bin/bash -lc ', '/bin/sh -c ', 'bash -lc ', 'sh -c ', '/bin/zsh -lc ']
const REVIEW_INPUT =
  /(?:^|[\s/'"])(?:rule-skills\b|stack\/\d+\/|merges\/|incoming\/|range-diff\.txt\b|SKILL\.md\b|(?:diff|since)(?:\.patch\b|\/))/u
const PRINTS_FILE =
  /(?:^|[;&|\n]\s*|-exec(?:dir)?\s+)(?:(?:do|then)\s+|xargs\s+(?:-\S+\s+(?:\d+\s+)?)*)?(?:cat|sed|head|tail|nl)\b/u
// Codex can log the full output but show only about 10,000 tokens (roughly four bytes each).
const MODEL_OUTPUT_BYTES = 40_000
const TRUNCATION =
  /(?:\d+ (?:tokens|characters|chars|lines) truncated|(?:output truncated|truncated output)\b)/iu
const OUTPUT_LIMIT = 300

type Command = { command: string; exitCode: number | null; output: string }

/** The `command_execution` items Codex finished, in order. */
function codexCommands(events: Events): Command[] {
  return events.flatMap((event) => {
    const item = event.item
    if (event.type !== 'item.completed' || !isObject(item)) return []
    if (item.type !== 'command_execution' || typeof item.command !== 'string') return []
    const exitCode = typeof item.exit_code === 'number' ? item.exit_code : null
    const output = typeof item.aggregated_output === 'string' ? item.aggregated_output : ''
    return [{ command: item.command, exitCode, output }]
  })
}

/** The command a shell wrapper runs: Codex reports `/bin/bash -lc "sed -n 1,9p a.ts"`. */
function unwrapped(command: string): string {
  const wrapper = SHELL_WRAPPERS.find((prefix) => command.startsWith(prefix))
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
  stdout: string,
  where: { cwd: string; addDirs: readonly string[] },
): { reads: string[]; searches: string[]; commands: string[]; truncatedReviewInput?: true } {
  let truncatedReviewInput = false
  const run = where.addDirs[0]
  const rules = run === undefined ? undefined : resolve(run, 'rules') + '/'
  const reads = new Set<string>()
  const searches = new Set<string>()
  const commands: string[] = []
  for (const { command, exitCode, output } of codexCommands(jsonEvents(stdout))) {
    const inner = unwrapped(command)
    commands.push(`exit ${exitCode ?? '?'}: ${inner}`)
    const [first = ''] = inner.split(/\s+/u)
    const search = SEARCHERS.has(first)
    if (search) searches.add(inner)
    if (!search || PRINTS_FILE.test(inner)) {
      const read = exitCode === 0 ? readPaths(inner, output, where) : undefined
      for (const path of read?.paths ?? []) reads.add(path)
      // A glob or a marker in the middle of the output cannot prove a read.
      if (
        (REVIEW_INPUT.test(inner) ||
          (rules !== undefined &&
            inner
              .split(/[\s'";&|]+/u)
              .some((word) => resolve(where.cwd, word).startsWith(rules)))) &&
        (Buffer.byteLength(output) >= MODEL_OUTPUT_BYTES ||
          (read?.truncated ?? TRUNCATION.test(output)))
      ) {
        truncatedReviewInput = true
      }
    }
  }
  return {
    reads: [...reads],
    searches: [...searches],
    commands,
    ...(truncatedReviewInput ? { truncatedReviewInput } : {}),
  }
}

/** The commands that exited non-zero, one line each with the start of their output; empty when none failed. */
export function failedCommands(stdout: string): string {
  return codexCommands(jsonEvents(stdout))
    .filter(({ exitCode }) => exitCode !== null && exitCode !== 0)
    .map(({ command, exitCode, output }) => {
      const text = output.trim().replaceAll('\n', ' ')
      const shown = text.length > OUTPUT_LIMIT ? `${text.slice(0, OUTPUT_LIMIT)}...` : text
      return `exit ${exitCode}: ${unwrapped(command)}${shown === '' ? '' : ` -> ${shown}`}`
    })
    .join('\n')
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
  stdout: string,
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
  const message = codexErrorMessage(jsonEvents(error.stdout))
  const commands = failedCommands(error.stdout)
  if (message === undefined) return { message: withCommands(error.message, commands), usage: null }
  const [first = ''] = error.message.split('\n')
  return { message: withCommands(`${first}: ${message}`, commands), usage: null }
}
