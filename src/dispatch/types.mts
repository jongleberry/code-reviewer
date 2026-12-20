import type { QueueEntry } from '../review/index.mts'
import type { RunExit, RunLine } from '../run/output.mts'
import type { WaitLine } from '../wait/wait.mts'
import type { Attention } from './classify.mts'

/** Reviews running at once, each on a different pull request. */
export const MAX_CONCURRENT = 3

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
  /** Runs `run` for the request and returns its JSON line; a child that printed none becomes an `error` line. */
  run(request: RunRequest): Promise<RunLine>
  /** Saves `text` as one file in the outbox and returns its path. */
  outbox(name: string, text: string): string
  now(): Date
}

export type DispatchOptions = {
  /** Start-up: sweep the queue instead of waiting, and take in-progress entries abandoned earlier. */
  sweep: boolean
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
  /** hook-harness was down, so the queue was swept instead. */
  outage: boolean
}
