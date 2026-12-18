import { config } from './config.mts'

export async function get(path: string): Promise<Response> {
  let lastError: unknown
  for (let attempt = 0; attempt <= config.retries; attempt += 1) {
    try {
      return await fetch(`${config.baseUrl}${path}`, {
        signal: AbortSignal.timeout(config.timeoutMs),
      })
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}
