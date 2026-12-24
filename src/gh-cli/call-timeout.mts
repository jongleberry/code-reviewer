import { callEndpoint } from './retry-safety.mts'

/** What is kept of a stopped call: not its error, whose cause can hold the command's output. */
type Stall = {
  message: string
  /** What happened next, set by the retry policy; absent when the runner has none. */
  next?: string
}

/** A command stopped at its time limit. The message never holds the arguments, only what was called. */
export class CallTimeoutError extends Error {
  /** What was called, such as `git fetch` or `gh api repos/o/r/pulls/1`. */
  readonly call: string
  readonly durationMs: number
  readonly stall: Stall

  constructor(call: string, durationMs: number, cause: unknown) {
    const message = `${call} was stopped after ${Math.round(durationMs / 1000)}s without finishing`
    super(message, { cause })
    this.name = 'CallTimeoutError'
    this.call = call
    this.durationMs = durationMs
    this.stall = { message }
  }
}

/** A program that imports the library may never read the stalls, so only the newest are kept. */
export const MAX_STALLS = 100

const stalled: Stall[] = []

export function recordStall({ stall }: CallTimeoutError): void {
  stalled.push(stall)
  if (stalled.length > MAX_STALLS) stalled.shift()
}

/**
 * One line per call stopped at its limit since the last read, at most the newest `MAX_STALLS`, and
 * forgets them.
 */
export function takeStalledCalls(): string[] {
  return stalled
    .splice(0)
    .map(({ message, next }) => (next === undefined ? message : `${message}; ${next}`))
}

const MINUTE_MS = 60_000

/** For one `gh` call, every page of a paginated read included. */
export const GH_TIMEOUT_MS = 2 * MINUTE_MS

/** A full clone downloads the whole history, so it is slow without being stalled. */
export const FULL_HISTORY_TIMEOUT_MS = 15 * MINUTE_MS

const GIT_NETWORK_TIMEOUTS_MS = new Map([
  ['ls-remote', MINUTE_MS],
  ['fetch', 2 * MINUTE_MS],
  ['clone', FULL_HISTORY_TIMEOUT_MS],
])

/** The global `git` options that take the next argument as their value. */
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace'])

function gitSubcommand(args: readonly string[]): string {
  for (let at = 0; at < args.length; at += 1) {
    const arg = String(args[at])
    if (GIT_VALUE_OPTIONS.has(arg)) at += 1
    else if (!arg.startsWith('-')) return arg
  }
  return ''
}

/** The limit of a `git` call that uses the network; undefined for a local one, which has none. */
export function gitTimeoutMs(args: readonly string[]): number | undefined {
  return GIT_NETWORK_TIMEOUTS_MS.get(gitSubcommand(args))
}

/** Names a call without its values, which can hold a token, a body or a search. */
export function callName(command: string, args: readonly string[]): string {
  if (command === 'git') return `git ${gitSubcommand(args)}`.trimEnd()
  if (command !== 'gh') return command
  const [first = '', second = ''] = args
  return first === 'api'
    ? `gh api ${callEndpoint(args)}`.trimEnd()
    : `gh ${first} ${second}`.trimEnd()
}
