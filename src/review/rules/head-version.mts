import { posix } from 'node:path'
import { parseYamlConfig } from './yaml-config.mts'

export type Change = { projects: Set<string>; locks: Set<string>; manifest: boolean }
type Entry = { version?: string }
type Importer = Record<string, Record<string, Entry | string>>
type Lock = { importers?: Record<string, Importer>; packages?: Record<string, Importer & Entry> }
const sections = ['dependencies', 'devDependencies', 'optionalDependencies']

function direct(lock: Lock, file: string, project: string, name: string, manifest: boolean) {
  const workspace = posix.relative(posix.dirname(file), project)
  if (file.endsWith('package-lock.json')) {
    const packages = lock.packages
    // For a lock-only bump the install path alone does not prove this is a project.
    if (
      !manifest &&
      ![...sections, 'peerDependencies'].some(
        (key) => packages?.[workspace]?.[key]?.[name] !== undefined,
      )
    )
      return undefined
    return packages?.[posix.join(workspace, 'node_modules', name)]?.version
  }
  const importer = lock.importers?.[workspace || '.']
  const versions = new Set<string | undefined>()
  for (const section of sections) {
    const entry = importer?.[section]?.[name]
    if (entry !== undefined) versions.add(typeof entry === 'string' ? entry : entry.version)
  }
  return versions.size === 1 ? [...versions][0] : undefined
}

function parseLock(file: string, text: string): Lock {
  if (file === 'pnpm-lock.yaml') return parseYamlConfig(text) as Lock
  if (file === 'package-lock.json') return JSON.parse(text) as Lock
  return {} // Yarn counts toward ambiguity but provides no supported importer entry.
}

/** A pin requires a single project, a single lockfile and an exact direct entry. */
export function headVersion(readHead: (path: string) => Promise<string | undefined>) {
  const cache = new Map<string, Lock | undefined>()
  return async (name: string, change: Change): Promise<{ version: string } | { note: string }> => {
    const skip = (
      code:
        | 'ambiguous-importer'
        | 'invalid-importer'
        | 'ambiguous-lockfile'
        | 'missing-lockfile'
        | 'no-direct-version'
        | 'unreadable-lockfile',
    ) => ({ note: name + ': version not pinned (' + code + ')' })
    const [project] = change.projects
    if (project === undefined || change.projects.size !== 1) return skip('ambiguous-importer')
    if (project.split('/').includes('..')) return skip('invalid-importer')
    const files = new Set(change.locks)
    try {
      // Locate lockfiles only. Never search parent node_modules directories.
      const dir = change.manifest ? project : posix.dirname([...change.locks][0] as string)
      const parts = dir === '.' ? [] : dir.split('/')
      for (let i = 0; i <= parts.length; i++) {
        for (const file of ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock']) {
          const path = posix.join(...parts.slice(0, i), file)
          if (!cache.has(path)) {
            const text = await readHead(path)
            cache.set(path, text === undefined ? undefined : parseLock(file, text))
          }
          if (cache.get(path) !== undefined) files.add(path)
        }
      }
      const [file] = files
      if (!file) return skip('missing-lockfile')
      if (files.size !== 1) return skip('ambiguous-lockfile')
      const lock = cache.get(file)
      if (!lock) return skip('missing-lockfile')
      const value = direct(lock, file, project, name, change.manifest)
      const version =
        typeof value === 'string' &&
        /^(\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?)(?:\([^\s]+\))*$/u.exec(value)?.[1]
      return version ? { version } : skip('no-direct-version')
    } catch {
      return skip('unreadable-lockfile')
    }
  }
}
