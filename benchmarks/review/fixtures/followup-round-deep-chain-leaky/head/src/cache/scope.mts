import type { Request } from '../handlers/types.mts'

/** Whose cached answers a request may see: those of its own region. */
export function scopeOf(request: Request): string {
  return request.auth.region
}
