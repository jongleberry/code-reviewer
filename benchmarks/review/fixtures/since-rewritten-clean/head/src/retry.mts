const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function retry<T>(
  run: () => Promise<T>,
  attempts: number,
  delayMs: number,
): Promise<T> {
  let failure: unknown
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await run()
    } catch (error) {
      failure = error
      await sleep(delayMs * 2 ** attempt)
    }
  }
  throw failure
}
