import type { Request } from '../handlers/types.mts'

/** Whose cached answers a request may see: those of its own tenant. */
export function scopeOf(request: Request): string {
  return request.auth.tenantId
}
