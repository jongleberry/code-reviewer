import { logger } from '../logger.mts'

export type Session = { id: string; userId: string; expiresAt: number }

export type SessionStore = {
  get(token: string): Session | undefined
  delete(token: string): void
}

export function findSession(store: SessionStore, token: string, now: number): Session | null {
  const session = store.get(token)
  if (session === undefined) return null
  if (session.expiresAt <= now) {
    logger.info('session expired', { id: session.id })
    store.delete(token)
    return null
  }
  return session
}

export function remaining(session: Session, now: number): number {
  return Math.max(0, session.expiresAt - now)
}

export function isFresh(session: Session, now: number, windowMs = 300_000): boolean {
  return remaining(session, now) > windowMs
}

export function extend(session: Session, now: number, ttlMs: number): Session {
  return { ...session, expiresAt: now + ttlMs }
}

export function tokenOf(header: string | undefined): string | undefined {
  const match = /^Session\s+([A-Za-z0-9_-]{20,})$/u.exec(header ?? '')
  return match?.[1]
}
