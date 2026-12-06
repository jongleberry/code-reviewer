import type { RouteOptions } from '../handlers/types.mts'

/** How each route is served. */
export const routes: Record<string, RouteOptions> = {
  health: { cache: 'none' },
  catalog: { cache: 'shared' },
}
