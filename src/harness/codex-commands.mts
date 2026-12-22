import { resolve } from 'node:path'

import { OUTPUT_TOKENS } from './codex-args.mts'
import type { CommandLocation } from './codex-context.mts'
import { isObject } from './json.mts'

type Events = Iterable<Record<string, unknown>>

export const SEARCHERS = new Set(['rg', 'grep', 'egrep', 'fgrep', 'find', 'fd', 'ag', 'ls', 'tree'])
const SHELL_WRAPPER = /^(?:(?:\/bin\/)?(?:bash|sh)|\/bin\/zsh) -l?c /u
const PRINTS_FILE =
  /(?:^|[;&|\n]\s*|-exec(?:dir)?\s+)(?:(?:do|then)\s+|xargs\s+(?:-\S+\s+(?:\d+\s+)?)*)?(?:cat|sed|head|tail|nl)\b/u

const REVIEW_INPUT =
  /(?:^|[\s/'"])(?:review-context\.md\b|rule-skills\b|stack\/\d+\/|merges\/|incoming\/|range-diff\.txt\b|SKILL\.md\b|(?:diff|since)(?:\.patch\b|\/))/u
// Events log what a command printed, not what the model got, and omit the limit each call used.
// Only output past the limit we ask for was probably cut, at Codex's four bytes per token.
export const OUTPUT_BYTES = OUTPUT_TOKENS * 4

export type Command = { command: string; exitCode: number | null; output: string }

function finishedCommand(event: Record<string, unknown>): Command | undefined {
  const item = event.item
  if (event.type !== 'item.completed' || !isObject(item)) return undefined
  if (item.type !== 'command_execution' || typeof item.command !== 'string') return undefined
  const exitCode = typeof item.exit_code === 'number' ? item.exit_code : null
  const output = typeof item.aggregated_output === 'string' ? item.aggregated_output : ''
  return { command: item.command, exitCode, output }
}

/** The `command_execution` items Codex finished, in order. */
export function* codexCommands(events: Events): Generator<Command> {
  for (const event of events) {
    const command = finishedCommand(event)
    if (command) yield command
  }
}

/**
 * The commands whose output one result holds, in order: those of one `functions.exec` call, or a
 * command run outside any call.
 */
export function* codexResults(events: Events): Generator<Command[]> {
  let call: Command[] | undefined
  for (const event of events) {
    const item = event.item
    if (isObject(item) && item.type === 'tool_call' && item.tool === 'exec') {
      if (event.type === 'item.started') call = []
      if (event.type === 'item.completed' && call) yield call
      if (event.type === 'item.completed') call = undefined
      continue
    }
    const command = finishedCommand(event)
    if (!command) continue
    if (call) call.push(command)
    else yield [command]
  }
}

/** The command a shell wrapper runs: Codex reports `/bin/bash -lc "sed -n 1,9p a.ts"`. */
export function unwrapped(command: string): string {
  const wrapper = SHELL_WRAPPER.exec(command)?.[0]
  if (wrapper === undefined) return command
  const inner = command.slice(wrapper.length).trim()
  const quote = inner[0]
  const quoted = (quote === '"' || quote === "'") && inner.endsWith(quote) && inner.length > 1
  return quoted ? inner.slice(1, -1) : inner
}

/** Whether a command names a staged file or diff. */
function readsReviewInput(command: string, where: CommandLocation): boolean {
  return (
    REVIEW_INPUT.test(command) ||
    // The first added directory is the run directory, which holds what the step was given.
    where.addDirs.slice(0, 1).some((run) => {
      const staged = resolve(run) + '/'
      return command
        .split(/[\s'";&|]+/u)
        .some((word) => resolve(where.cwd, word).startsWith(staged))
    })
  )
}

/** A search prints matches, not files, unless it also prints what it finds. */
function printsFiles(command: string): boolean {
  const [first = ''] = command.split(/\s+/u)
  return !SEARCHERS.has(first) || PRINTS_FILE.test(command)
}

/** Whether a call that read review input printed more than its one result was asked to hold. */
export function execResultCut(call: readonly Command[], where: CommandLocation): boolean {
  const bytes = call.reduce((sum, { output }) => sum + Buffer.byteLength(output), 0)
  if (bytes <= OUTPUT_BYTES) return false
  return call.some(({ command }) => {
    const inner = unwrapped(command)
    return printsFiles(inner) && readsReviewInput(inner, where)
  })
}
