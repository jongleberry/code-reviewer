import { cacheLayer } from '../cache/layer.mts'
import type { Handler, RouteOptions } from './types.mts'

/** Puts a dynamic handler behind the cache layer its options ask for. */
export function dynamic(handler: Handler, options: RouteOptions): Handler {
  return cacheLayer(handler, options)
}
