import type { ChildProcess } from 'node:child_process'

// An explorer can go quiet between tool calls even after the main turn prints a result.
const RESULT_SILENCE_MS = 30_000
const CLEANUP_MS = 5_000

export function watchStall(
  child: Pick<ChildProcess, 'stdout' | 'stderr' | 'kill' | 'exitCode' | 'signalCode'>,
  ms: number | undefined,
  isFinal?: (line: string) => boolean,
  onStall?: () => void,
  /** Codex prints reconnect notices on stderr while its response stream is dead; only its event stream proves progress. */
  stderrResets = true,
  /** Kills the child sooner when `completed`, fed each stdout line in order, accepts the last one and nothing follows for `ms`. */
  afterCompleted?: { ms: number; completed: (line: string) => boolean },
) {
  let timer: NodeJS.Timeout | undefined
  let pending = ''
  let state: 'working' | 'answered' | 'terminating' | 'stalled' = 'working'
  let idle = false
  let firedMs: number | undefined

  const terminate = () => {
    state = 'terminating'
    child.kill('SIGTERM')
    timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      // Descendants can keep the pipes open after the CLI exits.
      child.stdout!.destroy()
      child.stderr!.destroy()
    }, CLEANUP_MS)
  }

  const activity = (answered: boolean) => {
    if (state === 'terminating' || state === 'stalled') return
    clearTimeout(timer)
    state = answered ? 'answered' : 'working'
    if (answered) timer = setTimeout(terminate, RESULT_SILENCE_MS)
    else {
      const limit = idle && afterCompleted ? Math.min(afterCompleted.ms, ms ?? Infinity) : ms
      if (limit !== undefined) {
        timer = setTimeout(() => {
          state = 'stalled'
          firedMs = limit
          child.kill()
          onStall?.()
        }, limit)
      }
    }
  }

  const stdout = (chunk: string) => {
    if (afterCompleted && !isFinal) {
      const lines = (pending + chunk).split('\n')
      pending = lines.pop()!
      // The detector may track state across lines, so it sees every one.
      let last = false
      for (const line of lines) last = afterCompleted.completed(line)
      idle = pending === '' && lines.length > 0 && last
      return activity(false)
    }
    if (!isFinal) return activity(false)
    // Feed every event to the per-run detector, even when dispatch and result
    // share a chunk. Plain JSON can finish without a trailing newline.
    const lines = (pending + chunk).split('\n')
    pending = lines.pop()!
    let answered = false
    for (const line of lines) answered = isFinal(line)
    activity(pending ? isFinal(pending) : answered)
  }
  const stderr = () => {
    if (stderrResets) activity(false)
  }
  child.stdout?.on('data', stdout)
  child.stderr?.on('data', stderr)
  activity(false)
  return {
    get state() {
      return state
    },
    /** The silence, in milliseconds, that killed the child; undefined until it stalls. */
    get stalledMs() {
      return firedMs
    },
    /** True when the stall came from the shorter wait after a completed command. */
    get afterCompleted() {
      return firedMs !== undefined && firedMs !== ms
    },
    stop() {
      child.stdout?.off('data', stdout)
      child.stderr?.off('data', stderr)
      clearTimeout(timer)
    },
  }
}
