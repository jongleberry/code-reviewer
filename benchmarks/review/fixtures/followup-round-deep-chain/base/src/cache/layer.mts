import type { Handler, RouteOptions } from '../handlers/types.mts'
import { keyFor } from './keys.mts'

const store = new Map<string, string>()

/** Answers from the store when a request with the same key was served before. */
export function cacheLayer(handler: Handler, options: RouteOptions): Handler {
  if (options.cache === 'none') return handler
  return (request) => {
    const key = keyFor(request)
    const hit = store.get(key)
    if (hit !== undefined) return hit
    const body = handler(request)
    store.set(key, body)
    return body
  }
}
