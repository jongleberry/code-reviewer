import { vi } from 'vitest'

import type { QueueEntry } from '../review/index.mts'
import { runLine, type RunExit, type RunLine } from '../run/output.mts'
import type { WaitAttention } from '../wait/handle.mts'
import type { WaitLine } from '../wait/wait.mts'
import type { DispatchIo, RunRequest } from './types.mts'

export const request = (pr: number, extra: Partial<RunRequest> = {}): RunRequest => ({
  repo: 'acme/widgets',
  pr,
  headSha: 'a'.repeat(40),
  ...extra,
})

/** A `run` line for `exitCode`, with the fields a test names. */
export function runResult(exitCode: RunExit, fields: Partial<RunLine> = {}): RunLine {
  const outcome = { 0: 'posted', 10: 'held', 11: 'noop', 12: 'error', 13: 'error' } as const
  return runLine(outcome[exitCode], exitCode, { repo: 'acme/widgets', pr: 1, ...fields })
}

export const waitResult = (
  patch: Partial<WaitLine> = {},
): Awaited<ReturnType<DispatchIo['wait']>> => ({
  outcome: 'work',
  exitCode: 0,
  error: null,
  requests: [],
  attention: [],
  problems: [],
  gap: false,
  timedOut: false,
  ...patch,
})

export const entry = (pr: number, extra: Partial<QueueEntry> = {}): QueueEntry => ({
  repo: 'acme/widgets',
  pr,
  headSha: 'a'.repeat(40),
  state: 'requested',
  isDraft: false,
  updatedAt: '2026-12-19T00:00:00Z',
  url: `https://github.com/acme/widgets/pull/${pr}`,
  ...extra,
})

/** A replies run that wait handed on: held unless a field says otherwise. */
export const replyAttention = (pr: number, fields: Partial<WaitAttention> = {}): WaitAttention => ({
  repo: 'acme/widgets',
  pr,
  outcome: 'held',
  exitCode: 10,
  reason: 'a reply hold',
  attention: [],
  reviewUrl: null,
  applyCommand: null,
  ...fields,
})

/**
 * A fake round: `run` answers from `answers` by pull request (an array is consumed one per call),
 * and records the order, the number running at once and the outbox files. A posted pull request
 * leaves the queue: its claim took the request label off. `answerWith` and `list` replace what `run`
 * and the queue answer without losing that.
 */
export function fakeIo(
  options: {
    wait?: Awaited<ReturnType<DispatchIo['wait']>> | Error
    queue?: QueueEntry[] | Error
    answers?: Record<number, RunLine | RunLine[]>
    /** Pull requests parked under `--post hold`, as `repo#pr` in lower case. */
    parked?: string[]
    /** Pull requests whose parked record is not yet due, as `repo#pr` in lower case. */
    waiting?: string[]
    /** Rounds of `wait` that already failed in a row. */
    failures?: number
    /** Resolves after this gate opens, so a test can hold runs in flight. */
    gate?: Promise<void>
  } = {},
) {
  const calls: RunRequest[] = []
  const outbox = new Map<string, string>()
  /** Pull requests whose parked record is on disk, as `repo#pr`: `wait` leaves it there (`--keep-parked`). */
  const holds = new Set<string>()
  /** Parked records moved later by `deferParked`, as `repo#pr` to the time. */
  const deferred = new Map<string, string>()
  const answered = new Set<string>()
  let listedNow = options.queue
  const claim = (req: RunRequest, line: RunLine) => {
    if (line.outcome === 'posted') answered.add(`${req.repo}#${req.pr}`)
    return line
  }
  const state = { running: 0, peak: 0, failures: options.failures ?? 0 }
  /** The pending mid-round sleeps; `tick` ends them, as the interval passing would. */
  const timers = new Set<() => void>()
  const tick = () => {
    for (const end of timers) end()
    timers.clear()
  }
  const io = {
    wait: vi.fn(async () => {
      if (options.wait instanceof Error) throw options.wait
      for (const req of options.wait?.requests ?? []) holds.add(`${req.repo}#${req.pr}`)
      return options.wait ?? waitResult()
    }),
    queue: vi.fn(async () => {
      if (listedNow instanceof Error) throw listedNow
      const listed =
        listedNow ??
        (options.wait instanceof Error ? [] : (options.wait?.requests ?? [])).map((req) =>
          entry(req.pr),
        )
      return listed.filter((item) => !answered.has(`${item.repo}#${item.pr}`))
    }),
    releaseParked: vi.fn((req: RunRequest) => {
      holds.delete(`${req.repo}#${req.pr}`)
    }),
    deferParked: vi.fn((req: RunRequest, until: string) => {
      if (holds.has(`${req.repo}#${req.pr}`)) deferred.set(`${req.repo}#${req.pr}`, until)
    }),
    gapSwept: vi.fn(),
    parkedHolds: vi.fn(() => new Set(options.parked ?? [])),
    parkedWaiting: vi.fn(() => new Set(options.waiting ?? [])),
    waitFailures: vi.fn(() => state.failures),
    setWaitFailures: vi.fn((count: number) => {
      state.failures = count
    }),
    // The backoff before `wait` passes at once; a mid-round interval waits for `tick`.
    sleep: vi.fn(async (_ms: number, signal?: AbortSignal) => {
      if (signal === undefined) return
      await new Promise<void>((resolve, reject) => {
        timers.add(resolve)
        signal.addEventListener('abort', () => {
          timers.delete(resolve)
          reject(signal.reason as Error)
        })
      })
    }),
    run: vi.fn(async (req: RunRequest) => {
      calls.push(req)
      state.running++
      state.peak = Math.max(state.peak, state.running)
      await options.gate
      state.running--
      const answer = options.answers?.[req.pr] ?? runResult(0, { pr: req.pr })
      const line = Array.isArray(answer) ? (answer.shift() as RunLine) : answer
      return claim(req, line)
    }),
    outbox: vi.fn((name: string, text: string) => {
      outbox.set(name, text)
      return `/state/outbox/${name}`
    }),
    now: () => new Date('2026-12-19T01:02:03.456Z'),
  } satisfies DispatchIo
  const answerWith = (answer: (req: RunRequest) => Promise<RunLine>) => {
    io.run.mockImplementation(async (req) => claim(req, await answer(req)))
  }
  const list = (entries: QueueEntry[]) => {
    listedNow = entries
  }
  return { io, calls, outbox, state, holds, deferred, timers, tick, answerWith, list }
}
