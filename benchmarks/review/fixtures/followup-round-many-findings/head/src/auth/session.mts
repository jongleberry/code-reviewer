export type Session = { userId: string; roles: string[] }

let active: Session = { userId: '', roles: [] }

/** The session of the request being handled. */
export function currentSession(): Session {
  return active
}

/** Called by the server for each request, with the session its cookie names. */
export function setSession(session: Session): void {
  active = session
}
