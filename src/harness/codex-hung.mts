import type { Usage } from '../review/benchmark/usage.mts'
import { CodexAnswerError } from './codex-output.mts'
import { isObject, jsonEvents } from './json.mts'
import type { Transcript } from './transcript.mts'

/** Fewer never-completed commands than this are ordinary: a command left behind at the end of a turn. */
const MIN_HUNG = 3
/** And they must be at least this share of the run's commands, so a few in a long run do not count. */
const MIN_HUNG_SHARE = 0.2

/** A run whose shell commands started and did not complete: what it answered was not read from them. */
export class HungCommandsError extends CodexAnswerError {
  constructor(what: string, hung: number, started: number, usage: Usage | null) {
    super(`${what} failed: ${hung} of ${started} shell commands never completed.`, usage, '')
  }
}

/**
 * The hung and started command counts of a run whose command runner hung, else undefined. Read
 * from the event stream alone: an `item.started` command with no `item.completed`, whatever the
 * model says about it. Codex logs both events, and commands overlap, so only the totals count.
 */
export function hungCommands(
  stdout: string | Transcript,
): { hung: number; started: number } | undefined {
  const started = new Set<unknown>()
  const running = new Set<unknown>()
  for (const { type, item } of jsonEvents(stdout)) {
    if (!isObject(item) || item.type !== 'command_execution') continue
    if (type === 'item.started') {
      started.add(item.id)
      running.add(item.id)
    } else if (type === 'item.completed') running.delete(item.id)
  }
  const hung = running.size
  if (hung < MIN_HUNG || hung < started.size * MIN_HUNG_SHARE) return undefined
  return { hung, started: started.size }
}
