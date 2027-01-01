import { setTimeout as wait } from 'node:timers/promises'

export type StatusIo = {
  fetch(url: string): Promise<Response>
  sleep?(ms: number): Promise<void>
}

const MAX_READS = 3
const FIRST_WAIT_MS = 200

/** Reads the service's status text, again after a 503, up to three reads in all. */
export async function getStatus(
  io: StatusIo,
  base: string,
  options: { timeout?: string } = {},
): Promise<string> {
  const query = options.timeout === undefined ? '' : `?wait=${encodeURIComponent(options.timeout)}`
  for (let read = 1; ; read++) {
    const response = await io.fetch(`${base}/status${query}`)
    if (response.ok) return response.text()
    await response.body?.cancel()
    if (response.status !== 503 || read === MAX_READS) {
      throw new Error(`status read failed: ${response.status}`)
    }
    const ms = FIRST_WAIT_MS * 2 ** (read - 1)
    await (io.sleep?.(ms) ?? wait(ms))
  }
}
