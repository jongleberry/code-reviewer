import { logger } from '../logger.mts'

export type RetryOptions = {
  attempts: number
  baseMs: number
  maxMs: number
  retryOn?: (error: unknown) => boolean
}

export function delayFor(attempt: number, options: Pick<RetryOptions, 'baseMs' | 'maxMs'>): number {
  return Math.min(options.maxMs, options.baseMs * 2 ** attempt)
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Runs `work` up to `attempts` times, waiting longer after each failure; the last error is thrown. */
export async function retry<T>(
  work: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt < options.attempts; attempt += 1) {
    try {
      return await work(attempt)
    } catch (error) {
      lastError = error
      if (options.retryOn?.(error) === false) throw error
      if (attempt === options.attempts - 1) break
      const wait = delayFor(attempt, options)
      logger.warn('retrying after a failure', { attempt: attempt + 1, wait })
      await sleep(wait)
    }
  }
  throw lastError
}

export const isTransient = (error: unknown): boolean => {
  const status = (error as { status?: number }).status
  return status === undefined || status === 429 || status >= 500
}
