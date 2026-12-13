import { posix } from 'node:path'
import { satisfies, validRange } from '../../../vendor/semver.mjs'
import { parseYamlConfig } from './yaml-config.mts'

export type Change = { projects: Set<string>; locks: Set<string>; manifest: boolean }
type Entry = { name?: string; version?: string }
type Importer = Partial<Record<'dependencies' | 'devDependencies', Record<string, Entry | string>>>
type Lock = { importers?: Record<string, Importer>; packages?: Record<string, Importer & Entry> }
const sections = ['dependencies', 'devDependencies'] as const

function versionOf(entry: Entry | string, name: string) {
  if (typeof entry === 'string') return entry
  if (entry.name !== undefined && entry.name !== name) return undefined
  return entry.version
}

function direct(lock: Lock, file: string, project: string, name: string) {
  const workspace = posix.relative(posix.dirname(file), project)
  if (file.endsWith('package-lock.json')) {
    const packages = lock.packages
    const importer = packages?.[workspace]
    if (!sections.some((section) => typeof importer?.[section]?.[name] === 'string'))
      return undefined
    const installed = packages?.[posix.join(workspace, 'node_modules', name)]
    return installed && versionOf(installed, name)
  }
  const importer = lock.importers?.[workspace || '.']
  const versions = new Set<string | undefined>()
  for (const section of sections) {
    const entry = importer?.[section]?.[name]
    if (entry !== undefined) versions.add(versionOf(entry, name))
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
  const manifests = new Map<string, Importer>()
  const cache = new Map<string, Lock | undefined>()
  return async (name: string, change: Change): Promise<{ version: string } | { note: string }> => {
    const skip = (
      code:
        | 'ambiguous-importer'
        | 'invalid-importer'
        | 'ambiguous-lockfile'
        | 'npm-shrinkwrap'
        | 'manifest-lock-mismatch'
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
        for (const file of [
          'npm-shrinkwrap.json',
          'pnpm-lock.yaml',
          'package-lock.json',
          'yarn.lock',
        ]) {
          const path = posix.join(...parts.slice(0, i), file)
          if (!cache.has(path)) {
            const text = await readHead(path)
            cache.set(path, text === undefined ? undefined : parseLock(file, text))
          }
          if (cache.get(path) === undefined) continue
          if (file === 'npm-shrinkwrap.json') return skip('npm-shrinkwrap')
          files.add(path)
        }
      }
      const [file] = files
      if (!file) return skip('missing-lockfile')
      if (files.size !== 1) return skip('ambiguous-lockfile')
      const lock = cache.get(file)
      if (!lock) return skip('missing-lockfile')
      const value = direct(lock, file, project, name)
      const version =
        typeof value === 'string' &&
        /^(\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?)(?:\([^\s]+\))*$/u.exec(value)?.[1]
      if (!version) return skip('no-direct-version')
      let manifest = manifests.get(project)
      if (!manifest) {
        const text = await readHead(posix.join(project, 'package.json'))
        manifest = text === undefined ? {} : (JSON.parse(text) as Importer)
        manifests.set(project, manifest)
      }
      for (const section of sections) {
        const range = manifest[section]?.[name]
        if (typeof range === 'string' && validRange(range) !== null && !satisfies(version, range))
          return skip('manifest-lock-mismatch')
      }
      return { version }
    } catch {
      return skip('unreadable-lockfile')
    }
  }
}
