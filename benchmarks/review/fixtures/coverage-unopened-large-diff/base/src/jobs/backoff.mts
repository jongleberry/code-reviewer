import { logger } from '../logger.mts'

export type Backoff = { baseMs: number; factor: number; maxMs: number; jitter: number }

export const DEFAULT_BACKOFF: Backoff = { baseMs: 500, factor: 2, maxMs: 60_000, jitter: 0.2 }

/** The wait before retry number `attempt` (0-based); `random` is injectable for tests. */
export function nextDelay(
  attempt: number,
  backoff: Backoff = DEFAULT_BACKOFF,
  random = Math.random,
): number {
  const raw = Math.min(backoff.maxMs, backoff.baseMs * backoff.factor ** attempt)
  const spread = raw * backoff.jitter
  return Math.round(raw - spread + random() * spread * 2)
}

export function schedule(
  attempts: number,
  backoff: Backoff = DEFAULT_BACKOFF,
  random = Math.random,
): number[] {
  return Array.from({ length: attempts }, (_, attempt) => nextDelay(attempt, backoff, random))
}

export function giveUp(attempt: number, maxAttempts: number, reason: string): boolean {
  const done = attempt + 1 >= maxAttempts
  if (done) logger.error('giving up on a job', { attempt: attempt + 1, reason })
  return done
}

export function totalWait(backoff: Backoff, attempts: number): number {
  let sum = 0
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    sum += Math.min(backoff.maxMs, backoff.baseMs * backoff.factor ** attempt)
  }
  return sum
}
