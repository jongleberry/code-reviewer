import type { ChildProcess } from 'node:child_process'

/**
 * Kills `child` with the signal a timeout uses when it writes nothing to stdout or stderr for
 * `ms`; each chunk restarts the wait. `onStall` runs just before the kill. Returns a function that
 * stops watching, for when the child has ended.
 */
export function watchStall(
  child: Pick<ChildProcess, 'stdout' | 'stderr' | 'kill'>,
  ms: number,
  onStall: () => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const start = () => {
    timer = setTimeout(() => {
      onStall()
      child.kill()
    }, ms)
  }
  const restart = () => {
    clearTimeout(timer)
    start()
  }
  child.stdout?.on('data', restart)
  child.stderr?.on('data', restart)
  start()
  return () => {
    child.stdout?.off('data', restart)
    child.stderr?.off('data', restart)
    clearTimeout(timer)
  }
}
