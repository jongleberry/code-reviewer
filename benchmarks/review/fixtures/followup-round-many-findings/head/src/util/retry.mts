import { RETRY_DELAY_MS } from '../config/retry.mts'
import { sleep } from './sleep.mts'

/** Calls `fn` up to `times` times, waiting `delayMs` between tries, and rethrows the last error. */
export async function retry<T>(
  times: number,
  fn: () => Promise<T>,
  delayMs: number = RETRY_DELAY_MS,
): Promise<T> {
  let last: unknown
  for (let attempt = 0; attempt < times; attempt++) {
    try {
      return await fn()
    } catch (error) {
      last = error
      await sleep(delayMs)
    }
  }
  throw last
}
