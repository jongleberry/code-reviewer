import type { QueueEntry } from '../review/index.mts'
import type { RunExit, RunLine } from '../run/output.mts'
import type { WaitLine } from '../wait/wait.mts'
import type { Attention } from './classify.mts'

export type RunRequest = {
  repo: string
  pr: number
  headSha: string | null
  /** A request parked under `--post hold` keeps that mode. */
  post?: 'hold'
  /** An in-progress entry an earlier session abandoned (start-up sweep only). */
  force?: true
}

/** What a round injects: the child commands, the queue, the outbox and the clock. */
export type DispatchIo = {
  /** Runs `wait` and returns its JSON line, including the error lines of exits 12 and 13. */
  wait(): Promise<Pick<WaitLine, 'outcome' | 'exitCode' | 'error'> & Partial<WaitLine>>
  queue(): Promise<QueueEntry[]>
  /** A sweep and its runs are done: `wait` no longer owes one for a gap. */
  gapSwept(): void
  /** Pull requests (`repo#pr`, repo lower-cased) parked under `--post hold`: a sweep keeps that mode. */
  parkedHolds(): ReadonlySet<string>
  /** Drops the saved hold of a request a run has finished with. */
  releaseParked(request: RunRequest): void
  /** Moves the parked record of a request a run did not finish to `until`, keeping its hold mode; none is created. */
  deferParked(request: RunRequest, until: string): void
  /** Pull requests (as above) a usage limit or a failure still has parked: not yet due again. */
  parkedWaiting(): ReadonlySet<string>
  /** Consecutive rounds whose `wait` failed unexpectedly (exit 13), kept across processes. */
  waitFailures(): number
  setWaitFailures(count: number): void
  /** Pauses before the next `wait` or mid-round queue read; rejects when `signal` aborts. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>
  /** Runs `run` for the request and returns its JSON line; a child that printed none becomes an `error` line. */
  run(request: RunRequest): Promise<RunLine>
  /** Saves `text` as one file in the outbox and returns its path. */
  outbox(name: string, text: string): string
  now(): Date
}

export type DispatchOptions = {
  /**
   * `wait`: wait for events. `queue`: sweep the queue instead of waiting; in-progress entries are
   * left alone. `start`: as `queue`, and also take in-progress entries an earlier session abandoned
   * (`run --force`), so only a session start may use it.
   */
  mode: 'wait' | 'queue' | 'start'
  /** Reviews running at once, each on a different pull request. */
  jobs: number
}

/** What a round prints: a short status, with the work for a person listed. */
export type DispatchStatus = {
  outcome: 'idle' | 'done' | 'attention' | 'error'
  exitCode: RunExit
  source: 'wait' | 'sweep'
  ran: number
  posted: number
  attention: Attention[]
  problems: string[]
  gap: boolean
  timedOut: boolean
  /** `wait` failed unexpectedly, so the queue was swept instead. */
  outage: boolean
  /** Requests a configuration problem kept from starting; the labels are still on. */
  skipped: { repo: string; pr: number }[]
  /** Runs that reported friction about the reviewer itself: read the outbox file. */
  friction: { repo: string; pr: number; outbox: string }[]
}
