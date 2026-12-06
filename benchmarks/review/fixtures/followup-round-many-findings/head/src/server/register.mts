import { gate } from './gate.mts'

export const handlers = new Map<string, () => unknown>()

/** Adds a route; the handler runs only when the path's feature flag is on. */
export function register(path: string, handler: () => unknown): void {
  handlers.set(path, gate(path, handler))
}
