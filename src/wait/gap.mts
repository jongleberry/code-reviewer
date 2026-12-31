import { join } from 'node:path'

import { pollEvents } from 'hook-harness/client'

/** Holds text while a `keepParked` caller owes the queue sweep for a gap (docs/wait.md). */
export const gapMarkerPath = (stateDir: string, name: string) => join(stateDir, `wait-${name}.gap`)

/**
 * `cursor` with each owner in `moved` (lower case) at `to` and every other owner where it was.
 * hook-harness exports no way to write a cursor, so its client builds this one from pages answered
 * here: nothing is sent, and the format stays the client's own.
 */
export async function moveCursor(
  cursor: string,
  owners: string[],
  moved: ReadonlySet<string>,
  to: Date,
): Promise<string> {
  const answer = async (input: string | URL | Request) => {
    // pollEvents asks with a URL string.
    const params = new URL(input as string).searchParams
    const gap = moved.has(params.get('owner') as string)
    const position = gap ? String(to.getTime()) : params.get('after')
    return Response.json({ events: [], cursor: position, gap })
  }
  const unread = new Set(owners.map((owner) => owner.toLowerCase()))
  let next = cursor
  for await (const batch of pollEvents({
    url: 'https://cursor.invalid/',
    token: 'unused',
    owner: owners,
    fetch: answer,
    after: cursor,
  })) {
    // The answers above never fail, so no batch is an error.
    next = (batch as { cursor: string }).cursor
    unread.delete(batch.owner)
    if (unread.size === 0) break
  }
  return next
}
