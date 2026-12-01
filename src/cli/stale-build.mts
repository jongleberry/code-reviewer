import { join } from 'node:path'

/** The build this code runs from, and the installed plugin build when it can be read and differs. */
export type BuildInfo = { running: string; installed?: string }

export type BuildIo = {
  /** The directory this code runs from. */
  root(): string
  readFile(path: string): string
  home: string
}

const CACHED_BUILD = /\/plugins\/cache\/[^/]+\/code-reviewer\/([^/]+)/u

/** The cache build directory name for a path under the plugin cache, else the path itself. */
function buildName(path: string): string {
  return CACHED_BUILD.exec(path)?.[1] ?? path
}

/** The `code-reviewer` install path in `installed_plugins.json`, undefined when it is not readable. */
function installedPath(io: BuildIo): string | undefined {
  try {
    const file = JSON.parse(io.readFile(join(io.home, '.claude/plugins/installed_plugins.json')))
    const entries = Object.entries(file.plugins as Record<string, Array<{ installPath?: unknown }>>)
    const found = entries.find(([id]) => id.startsWith('code-reviewer@'))?.[1][0]?.installPath
    return typeof found === 'string' ? found : undefined
  } catch {
    // Best effort: a missing or unreadable file only leaves the installed build out of the hint.
    return undefined
  }
}

/** Reads the running and installed builds; the installed one is left out when unknown or the same. */
export function readBuildInfo(io: BuildIo): BuildInfo {
  const running = buildName(io.root())
  const path = installedPath(io)
  const installed = path === undefined ? undefined : buildName(path)
  return installed === undefined || installed === running ? { running } : { running, installed }
}

/** The hint appended to a settings error that names an unknown key, which a stale build also causes. */
export function staleBuildHint(info: BuildInfo): string {
  const builds =
    info.installed === undefined
      ? `running build ${info.running}`
      : `running build ${info.running}, installed build ${info.installed}`
  return `(${builds}; an unknown key may be newer than the running build: restart the session to load the installed plugin, or run a current checkout's bin/code-reviewer)`
}
