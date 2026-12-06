import type { Request } from '../handlers/types.mts'
import { scopeOf } from './scope.mts'

/** The cache key of a request: what it asks for, within its scope. */
export function keyFor(request: Request): string {
  return `${scopeOf(request)}|${request.method}|${request.path}|${request.query}`
}
