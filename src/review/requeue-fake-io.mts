import type { TrackerIo } from '../tracker/types.mts'

/** A tracker whose files live in memory; `files` shows what was written, `now` is the clock. */
export function fileStore(now: () => Date): TrackerIo & { files: Map<string, string> } {
  const files = new Map<string, string>()
  return {
    files,
    dir: '/state',
    read: (path) => files.get(path),
    append: () => undefined,
    write: (path, text) => void files.set(path, text),
    now,
  }
}
