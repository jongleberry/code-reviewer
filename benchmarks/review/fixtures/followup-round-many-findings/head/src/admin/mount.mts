import { requireRole } from '../auth/guard.mts'
import { adminRoutes } from './routes.mts'

type App = { add(method: string, path: string, handler: (...args: never[]) => unknown): void }

/** Registers every admin route under /admin, each behind the admin role. */
export function mountAdmin(app: App): void {
  for (const route of adminRoutes) {
    app.add(route.method, `/admin${route.path}`, requireRole('admin', route.handler))
  }
}
