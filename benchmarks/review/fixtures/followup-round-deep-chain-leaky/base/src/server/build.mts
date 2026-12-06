import { routes } from '../config/app.mts'
import { makeHandler } from '../handlers/factory.mts'
import type { Handler } from '../handlers/types.mts'

/** Builds the handler of every configured route. */
export function buildRoutes(): Map<string, Handler> {
  const built = new Map<string, Handler>()
  for (const [name, options] of Object.entries(routes)) {
    built.set(name, makeHandler(name, options))
  }
  return built
}
