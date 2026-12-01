import type { RunTextCommand } from '../gh-cli/index.mts'
import { resolveTrustedAuthors, type TrustedAuthors } from './trust.mts'

/**
 * Reads a process shares across its `ReviewIo`s: who the reviewer is and who wrote the pull
 * request do not change within a run, so one lookup serves every instance.
 */
export type SharedReads = {
  trustedAuthors?: () => Promise<TrustedAuthors>
  /** Pull request authors by `repo#pr`, filled as they are read. */
  authors?: Map<string, Promise<string | undefined>>
}

/**
 * Looks the trusted logins up once for the process, however many callers ask at once, with the
 * runner of the first caller. A lookup that found nobody is not kept: the next read tries again.
 * `viewer` is false under App auth, where the viewer query always fails.
 */
export function rememberTrusted(
  identity: () => Promise<string | undefined>,
  viewer: () => boolean,
): (run: RunTextCommand) => Promise<TrustedAuthors> {
  let trusted: Promise<TrustedAuthors> | undefined
  return (run) => {
    trusted ??= resolveTrustedAuthors(run, identity, viewer()).then((found) => {
      if (found.size === 0) trusted = undefined
      return found
    })
    return trusted
  }
}

/** The pull request author through `shared`'s memory when it has one; a failed read is not kept. */
export async function rememberedAuthor(
  shared: SharedReads,
  key: string,
  read: () => Promise<string | undefined>,
): Promise<string | undefined> {
  const { authors } = shared
  if (authors === undefined) return read()
  const known = authors.get(key) ?? read()
  authors.set(key, known)
  try {
    return await known
  } catch (error) {
    authors.delete(key)
    throw error
  }
}
