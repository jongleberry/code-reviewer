import type { ReviewDeps } from '../cli/deps.mts'
import {
  activeLimit,
  PARK_FALLBACK_MS,
  parkRequest,
  parkUntil,
  writeLimit,
} from '../review/park-record.mts'
import type { LabelNames, PullTarget } from '../review/index.mts'
import { RUN_EXIT, runLine, type RunLine } from './output.mts'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Parks the request of a review that a usage limit stopped: the machine records that it is limited
 * until the reset (plus a margin), the pull request is parked until then, and the request label
 * goes back on (the claim took it off) so `queue` still shows it. This reviewer's own label event is
 * dropped by `wait`; the parked record is what hands the request back. A reset that is unknown
 * parks for the fixed interval, and the line says so. Nothing is posted.
 */
export async function parkFailed(
  line: RunLine,
  pull: PullTarget,
  names: LabelNames,
  deps: ReviewDeps,
): Promise<RunLine> {
  const { usageLimit } = line
  if (usageLimit === null) return line
  const store = deps.tracker()
  const { until, fallback } = parkUntil(usageLimit.resetsAt, store.now())
  writeLimit(store, { ...usageLimit, until, fallback })
  parkRequest(store, pull, until)
  const notes = fallback
    ? [
        `the reset time is unknown, so the request is parked for ${PARK_FALLBACK_MS / 60_000} minutes and tried again then`,
      ]
    : []
  try {
    await deps.createLabelIo(pull).add([names.requested])
  } catch (error) {
    notes.push(`could not put the request label back: ${message(error)}`)
  }
  return { ...line, parkedUntil: until, problems: [...line.problems, ...notes] }
}

/**
 * The line for a request that arrives while a usage limit is in force: it is parked for the same
 * time without a claim, a checkout or a model call. Undefined when no limit is in force.
 */
export async function parkedLine(
  pull: PullTarget,
  deps: ReviewDeps,
  base: Partial<RunLine>,
  pre: { names: LabelNames; labels: readonly string[] },
): Promise<RunLine | undefined> {
  const store = deps.tracker()
  const limit = activeLimit(store)
  if (limit === undefined) return undefined
  parkRequest(store, pull, limit.until)
  const problems: string[] = []
  // A request made by running `run` by hand carries no label yet; `wait` hands back only a labeled request.
  if (!pre.labels.includes(pre.names.requested)) {
    await deps
      .createLabelIo(pull)
      .add([pre.names.requested])
      .catch((error: unknown) => {
        problems.push(`could not put the request label on: ${message(error)}`)
      })
  }
  const { harness, resetText, resetsAt, until } = limit
  return runLine('noop', RUN_EXIT.noop, {
    ...base,
    problems,
    reason: `parked until ${until}: ${harness} usage limit reached${resetText === null ? '' : `; resets ${resetText}`}; it comes back as a request in the loop's post mode, so a hold needs the held label`,
    usageLimit: { harness, resetText, resetsAt },
    parkedUntil: until,
  })
}
