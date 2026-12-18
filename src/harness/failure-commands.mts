import { ExecError } from '../review/benchmark/exec.mts'
import { shellCommands } from './claude-shell.mts'
import { IncompleteRun } from './claude-usage.mts'
import { jsonEvents } from './json.mts'
import { StepFailure } from './runner.mts'
import { failedOutput } from './transcript.mts'

/**
 * The shell calls a failed Claude step made before it stopped, as `readStream` lists them for a
 * finished one: from the incomplete run itself, or from the transcript a non-zero exit left behind
 * (a turn cap, say). A failure from another harness lists none.
 */
export function failedCommands(error: unknown): string[] {
  // A grouped run wraps the step's failure in another StepFailure.
  let cause = error
  while (cause instanceof StepFailure) cause = cause.cause
  if (cause instanceof IncompleteRun) return cause.commands
  if (!(cause instanceof ExecError)) return []
  return shellCommands(jsonEvents(failedOutput(cause)))
}
