import { ExecError, StallError } from '../review/benchmark/exec.mts'
import type { Usage } from '../review/benchmark/usage.mts'
import { CodexAnswerError, readCodexAnswer } from './codex-output.mts'
import { codexUsage } from './codex-usage.mts'
import { isObject, jsonEvents } from './json.mts'
import { failedOutput, type Transcript } from './transcript.mts'
import type { FailureClass } from './types.mts'

/** Fewer never-completed commands than this are ordinary: a command left behind at the end of a turn. */
const MIN_HUNG = 3
/** And they must be at least this share of the run's commands, so a few in a long run do not count. */
const MIN_HUNG_SHARE = 0.2

/** A run whose shell commands started and did not complete: what it answered was not read from them. */
export class HungCommandsError extends CodexAnswerError {
  constructor(
    what: string,
    hung: number,
    started: number,
    usage: Usage | null,
    options?: ErrorOptions,
  ) {
    super(
      `${what} failed: ${hung} of ${started} shell commands never completed.`,
      usage,
      '',
      options,
    )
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

type Classify = (error: unknown) => FailureClass

/**
 * `error`, or a `HungCommandsError` in its place when the commands of its run hung. An error that
 * `classify` knows (a usage or rate limit, a credential problem) keeps its own classification.
 */
function hungOr(
  error: unknown,
  stdout: string | Transcript,
  what: string,
  usage: Usage,
  classify: Classify,
): unknown {
  const hang = hungCommands(stdout)
  if (hang === undefined || classify(error).kind !== 'other') return error
  const spent = usage.turns === 0 ? null : usage
  return new HungCommandsError(what, hang.hung, hang.started, spent, { cause: error })
}

/** `readCodexAnswer`, which also rejects the answer of a run whose commands hung, or its lack of one. */
export function readUnhungAnswer(
  stdout: string | Transcript,
  lastMessage: string,
  what: string,
  usage: Usage,
  classify: Classify,
): unknown {
  let answer: unknown
  try {
    answer = readCodexAnswer(stdout, lastMessage, what, usage)
  } catch (error) {
    throw hungOr(error, stdout, what, usage, classify)
  }
  const hang = hungCommands(stdout)
  if (hang) throw new HungCommandsError(what, hang.hung, hang.started, usage)
  return answer
}

/**
 * What to throw for a Codex process that failed. A stall or the run deadline is already a timeout;
 * any other exit after hung commands would read as a crash, so it becomes a `HungCommandsError`.
 */
export function exitFailure(
  error: unknown,
  what: string,
  model: string,
  classify: Classify,
): unknown {
  if (!(error instanceof ExecError) || error instanceof StallError) return error
  if ((error.cause as { killed?: unknown } | undefined)?.killed === true) return error
  const stdout = failedOutput(error)
  return hungOr(error, stdout, what, codexUsage(stdout, model), classify)
}
