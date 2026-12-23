/**
 * `Promise.all` that also waits for the rest after a failure, then rejects with the first one. A
 * call still running when a command ends could not report that it was stopped at its time limit.
 */
export async function joinAll<T extends readonly unknown[]>(
  reads: readonly [...T],
): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  try {
    return await Promise.all(reads)
  } finally {
    await Promise.allSettled(reads)
  }
}
