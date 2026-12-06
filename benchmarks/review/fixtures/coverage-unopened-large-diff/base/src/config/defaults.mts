import { logger } from '../logger.mts'

export type Settings = {
  port: number
  host: string
  requestTimeoutMs: number
  maxBodyBytes: number
  allowedOrigins: string[]
}

export const DEFAULTS: Settings = {
  port: 8080,
  host: '127.0.0.1',
  requestTimeoutMs: 15_000,
  maxBodyBytes: 1_048_576,
  allowedOrigins: [],
}

/** Overlays `overrides` on the defaults, ignoring keys the settings do not have. */
export function withDefaults(overrides: Record<string, unknown>): Settings {
  const merged: Record<string, unknown> = { ...DEFAULTS }
  for (const [key, value] of Object.entries(overrides)) {
    if (!(key in DEFAULTS)) {
      logger.warn('unknown setting ignored', { key })
      continue
    }
    if (typeof value !== typeof DEFAULTS[key as keyof Settings]) {
      logger.warn('setting has the wrong type', { key })
      continue
    }
    merged[key] = value
  }
  return merged as Settings
}

export function describe(settings: Settings): string {
  return `${settings.host}:${settings.port} (timeout ${settings.requestTimeoutMs}ms)`
}
