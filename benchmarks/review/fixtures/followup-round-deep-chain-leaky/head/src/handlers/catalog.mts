import type { Request } from './types.mts'

const PRICES: Record<string, number> = { acme: 90, globex: 120 }

/** The catalog, priced for the caller's tenant. */
export function catalog(request: Request): string {
  return `price=${PRICES[request.auth.tenantId] ?? 100}`
}
