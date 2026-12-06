import { dynamicFor, isDynamic, lookup } from './registry.mts'
import type { Handler, RouteOptions } from './types.mts'

const pathCache = new Map<string, string>()

/** Serves a static page from memory, keyed by its path. */
function withPathCache(handler: Handler): Handler {
  return (request) => {
    const hit = pathCache.get(request.path)
    if (hit !== undefined) return hit
    const body = handler(request)
    pathCache.set(request.path, body)
    return body
  }
}

/** The handler a route name stands for, with the caching its options ask for. */
export function makeHandler(name: string, options: RouteOptions): Handler {
  const base = lookup(name)
  if (options.cache === 'none') return base
  if (isDynamic(name)) return dynamicFor(name, base, options)
  return withPathCache(base)
}
