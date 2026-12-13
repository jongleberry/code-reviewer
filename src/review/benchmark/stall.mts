import type { ChildProcess } from 'node:child_process'

// An explorer can go quiet between tool calls even after the main turn prints a result.
const RESULT_SILENCE_MS = 30_000
const CLEANUP_MS = 5_000

export function watchStall(
  child: Pick<ChildProcess, 'stdout' | 'stderr' | 'kill' | 'exitCode' | 'signalCode'>,
  ms: number | undefined,
  isFinal?: (line: string) => boolean,
) {
  let timer: NodeJS.Timeout | undefined
  let pending = ''
  let state: 'working' | 'answered' | 'terminating' | 'stalled' = 'working'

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
    else if (ms !== undefined) {
      timer = setTimeout(() => {
        state = 'stalled'
        child.kill()
      }, ms)
    }
  }

  const stdout = (chunk: string) => {
    if (!isFinal) return activity(false)
    // execFile decodes UTF-8. Only the last line can still be a candidate, even
    // when a result and subsequent explorer activity arrive in the same chunk.
    const text = pending + chunk
    const end = text.endsWith('\n') ? text.length - 1 : text.length
    const last = text.slice(text.lastIndexOf('\n', end - 1) + 1, end)
    pending = text.endsWith('\n') ? '' : last
    activity(isFinal(last))
  }
  const stderr = () => activity(false)
  child.stdout?.on('data', stdout)
  child.stderr?.on('data', stderr)
  activity(false)
  return {
    get state() {
      return state
    },
    stop() {
      child.stdout?.off('data', stdout)
      child.stderr?.off('data', stderr)
      clearTimeout(timer)
    },
  }
}
