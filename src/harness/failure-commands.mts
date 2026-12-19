import { ExecError } from '../review/benchmark/exec.mts'
import { shellCommands } from './claude-shell.mts'
import { IncompleteRun } from './claude-usage.mts'
import { jsonEvents } from './json.mts'
import { StepFailure, type StepRan } from './runner.mts'
import type { Usage } from '../review/benchmark/usage.mts'
import { failedOutput } from './transcript.mts'

/** A grouped run's failure: the failing group's, with the shell calls of the groups that finished before it. */
export class GroupedStepFailure extends StepFailure {
  readonly earlierCommands: readonly string[]

  constructor(
    message: string,
    usage: Usage | null,
    ran: StepRan,
    cause: unknown,
    earlierCommands: readonly string[],
  ) {
    super(message, usage, ran, cause)
    this.earlierCommands = earlierCommands
  }
}

/**
 * The shell calls a failed Claude step made before it stopped, as `readStream` lists them for a
 * finished one: from the incomplete run itself, or from the transcript a non-zero exit left behind
 * (a turn cap, say), after the calls of any earlier groups of a grouped run. A failure from another
 * harness lists none.
 */
export function failedCommands(error: unknown): string[] {
  // A grouped run wraps the step's failure in another StepFailure.
  // It carries the calls of the groups that finished first, which come before the failing one's.
  const earlier: string[] = []
  let cause = error
  while (cause instanceof StepFailure) {
    if (cause instanceof GroupedStepFailure) earlier.push(...cause.earlierCommands)
    cause = cause.cause
  }
  return [...earlier, ...failingCommands(cause)]
}

function failingCommands(cause: unknown): string[] {
  if (cause instanceof IncompleteRun) return cause.commands
  if (!(cause instanceof ExecError)) return []
  return shellCommands(jsonEvents(failedOutput(cause)))
}
