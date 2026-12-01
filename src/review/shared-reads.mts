import type { ReviewFile } from '../review-payload/index.mts'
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
  /** The changed files by `repo#pr@head`; a head's file list never changes. */
  files?: Map<string, Promise<ReviewFile[]>>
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

/** A read through `memory` when there is one; a failed read, or one that found nothing (undefined), is not kept. */
export async function remembered<T>(
  memory: Map<string, Promise<T>> | undefined,
  key: string,
  read: () => Promise<T>,
): Promise<T> {
  if (memory === undefined) return read()
  const known = memory.get(key) ?? read()
  memory.set(key, known)
  try {
    const found = await known
    if (found === undefined && memory.get(key) === known) memory.delete(key)
    return found
  } catch (error) {
    memory.delete(key)
    throw error
  }
}
