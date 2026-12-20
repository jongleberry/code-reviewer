import { RUN_EXIT, type RunExit } from '../run/output.mts'
import type { Attention } from './classify.mts'
import type { DispatchStatus } from './types.mts'

/** The status a round prints: the exit code follows what needs a person. */
export function statusOf(
  patch: Partial<DispatchStatus> & Pick<DispatchStatus, 'source'>,
  attention: Attention[],
  problems: string[],
  friction: DispatchStatus['friction'],
): DispatchStatus {
  const exitCode: RunExit = attention.some((item) => item.kind === 'configuration')
    ? RUN_EXIT.precondition
    : attention.length > 0
      ? RUN_EXIT.held
      : patch.ran === 0 && patch.timedOut === true
        ? RUN_EXIT.noop
        : RUN_EXIT.posted
  const outcome: DispatchStatus['outcome'] =
    exitCode === RUN_EXIT.precondition
      ? 'error'
      : exitCode === RUN_EXIT.held
        ? 'attention'
        : exitCode === RUN_EXIT.noop
          ? 'idle'
          : 'done'
  return {
    ran: 0,
    posted: 0,
    gap: false,
    timedOut: false,
    outage: false,
    skipped: [],
    ...patch,
    friction,
    outcome,
    exitCode,
    attention,
    problems,
  }
}
