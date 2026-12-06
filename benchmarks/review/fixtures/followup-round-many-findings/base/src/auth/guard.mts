import { currentSession } from './session.mts'

/** Wraps a handler so it runs only for a session that holds `role`; anyone else gets a 403. */
export function requireRole<A extends unknown[], R>(role: string, handler: (...args: A) => R) {
  return (...args: A): R => {
    if (!currentSession().roles.includes(role)) throw new Error('403 Forbidden')
    return handler(...args)
  }
}
