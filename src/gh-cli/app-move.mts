import type { FetchJson } from './app-auth.mts'

/** How long the optional moved-repository lookup may hold back a not-installed error. */
export const MOVED_PROBE_MS = 5_000

/** Public reads and all App installation attempts share one best-effort deadline. */
export async function renamedTo(
  owner: string,
  repo: string,
  apiUrl: string,
  fetchJson: FetchJson,
  call: (method: string, path: string, signal: AbortSignal) => Promise<unknown>,
  tokenFor: (id: string, signal: AbortSignal) => Promise<string>,
  parent?: AbortSignal,
): Promise<string | undefined> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(undefined)
    }, MOVED_PROBE_MS)
  })
  try {
    return await Promise.race([
      probeMove(parent ? AbortSignal.any([parent, controller.signal]) : controller.signal),
      deadline,
    ])
  } catch {
    // A failed installation listing cannot establish a move. Preserve the original 404.
    return undefined
  } finally {
    clearTimeout(timer)
  }
  async function probeMove(signal: AbortSignal) {
    const readName = async (token?: string) => {
      try {
        const response = await fetchJson(`${apiUrl}/repos/${owner}/${repo}`, {
          method: 'GET',
          headers: {
            accept: 'application/vnd.github+json',
            'x-github-api-version': '2022-11-28',
            ...(token !== undefined && { authorization: `Bearer ${token}` }),
          },
          signal,
        })
        if (!response.ok) return undefined
        const name = ((await response.json()) as Record<string, unknown>).full_name
        return typeof name === 'string' ? name : undefined
      } catch {
        return undefined
      }
    }
    // Fetch follows redirects. A public answer avoids minting any tokens.
    let name = await readName()
    for (let page = 1; name === undefined; page++) {
      signal.throwIfAborted()
      const entries = await call('GET', `/app/installations?per_page=100&page=${page}`, signal)
      if (!Array.isArray(entries)) return undefined
      for (const entry of entries) {
        signal.throwIfAborted()
        if (typeof entry?.id !== 'number') continue
        try {
          name = await readName(await tokenFor(String(entry.id), signal))
        } catch {
          // A suspended installation may fail to mint. Others can still see the move.
          continue
        }
        if (name !== undefined) break
      }
      if (entries.length < 100) break
    }
    return name?.toLowerCase() === `${owner}/${repo}`.toLowerCase() ? undefined : name
  }
}
