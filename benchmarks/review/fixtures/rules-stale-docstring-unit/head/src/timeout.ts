export type Config = Record<string, number | undefined>

/**
 * Returns the timeout stored under `key` in seconds, or 30 when the key is missing.
 */
export function readTimeout(config: Config, key: string): number {
  return (config[key] ?? 30) * 1000
}

export function fetchWithTimeout(config: Config, run: () => void): void {
  setTimeout(run, readTimeout(config, 'fetch'))
}
