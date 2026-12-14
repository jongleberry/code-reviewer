import { posix } from 'node:path'
import { satisfies, validRange } from '../../../vendor/semver.mjs'
import { parseYamlConfig } from './yaml-config.mts'

export type Change = {
  uncertain: boolean
  projects: Set<string>
  locks: Map<string, Set<string>>
  unidentified: Set<string>
}
type Entry = { name?: string; version?: string }
const sections = ['dependencies', 'devDependencies'] as const
const importerSections = [...sections, 'optionalDependencies', 'peerDependencies'] as const
type Importer = Partial<Record<(typeof importerSections)[number], Record<string, Entry | string>>>
type Lock = { importers?: Record<string, Importer>; packages?: Record<string, Importer & Entry> }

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

type Resolution = { version: string } | { note: string }

/** All changed importers must independently resolve to the same exact version. */
export function headVersion(readHead: (path: string) => Promise<string | undefined>) {
  const manifests = new Map<string, Importer>()
  const cache = new Map<string, Promise<Lock | undefined>>()

  async function readLock(path: string, file: string) {
    const text = await readHead(path)
    return text === undefined ? undefined : parseLock(file, text)
  }

  function cachedLock(path: string, file: string) {
    let lock = cache.get(path)
    if (!lock) {
      lock = readLock(path, file)
      cache.set(path, lock)
    }
    return lock
  }

  async function projectVersion(
    name: string,
    change: Change,
    project: string,
  ): Promise<Resolution> {
    const skip = (
      code:
        | 'invalid-importer'
        | 'ambiguous-lockfile'
        | 'npm-shrinkwrap'
        | 'manifest-lock-mismatch'
        | 'missing-lockfile'
        | 'no-direct-version'
        | 'unreadable-lockfile',
    ) => ({ note: name + ': version not pinned (' + code + ')' })
    if (project.split('/').includes('..')) return skip('invalid-importer')
    const files = new Set<string>()
    for (const [path, owners] of change.locks) {
      // A relocated lock may name projects outside its directory.
      if (owners.size) {
        if (owners.has(project)) files.add(path)
        continue
      }
      const dir = posix.dirname(path)
      const applies = (candidate: string) =>
        dir === '.' || candidate === dir || candidate.startsWith(dir + '/')
      if (applies(project) || ![...change.projects].some(applies)) files.add(path)
    }
    try {
      // Locate lockfiles only. Never search parent node_modules directories.
      const parts = project === '.' ? [] : project.split('/')
      for (let i = 0; i <= parts.length; i++) {
        for (const file of [
          'npm-shrinkwrap.json',
          'pnpm-lock.yaml',
          'package-lock.json',
          'yarn.lock',
        ]) {
          const path = posix.join(...parts.slice(0, i), file)
          if ((await cachedLock(path, file)) === undefined) continue
          if (file === 'npm-shrinkwrap.json') return skip('npm-shrinkwrap')
          files.add(path)
        }
      }
      const [file] = files
      if (!file) return skip('missing-lockfile')
      if (files.size !== 1) return skip('ambiguous-lockfile')
      const lock = await cachedLock(file, posix.basename(file))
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

  async function resolve(name: string, change: Change): Promise<Resolution> {
    const ambiguous = { note: name + ': version not pinned (ambiguous-importer)' }
    let version: string | undefined
    if (change.uncertain) return ambiguous
    const projects = new Set(change.projects)
    const locks = new Map(change.locks)
    const pnpmLock = (path: string) => cachedLock(path, 'pnpm-lock.yaml').catch(() => undefined)
    // A hunk can omit the workspace header. Check even ineligible owners so another importer cannot mask them.
    for (const path of change.unidentified) {
      if (!projects.size) return ambiguous
      const lock = await pnpmLock(path)
      if (!lock?.importers) return ambiguous
      for (const [workspace, importer] of Object.entries(lock.importers)) {
        if (importerSections.some((section) => importer?.[section]?.[name] !== undefined)) {
          projects.add(posix.join(posix.dirname(path), workspace))
        }
      }
    }
    // A range-only edit can leave the importer out of the lockfile diff.
    // Match the full lock against known projects without adding unchanged siblings.
    for (const [path, declared] of locks) {
      if (!path.endsWith('pnpm-lock.yaml')) continue
      const lock = await pnpmLock(path)
      const owners = new Set(declared)
      for (const project of projects) {
        const workspace = posix.relative(posix.dirname(path), project) || '.'
        // Ancestor locks already participate in the full project path search.
        if ((workspace === '..' || workspace.startsWith('../')) && lock?.importers?.[workspace])
          owners.add(project)
      }
      locks.set(path, owners)
    }
    const resolvedChange = { ...change, projects, locks }
    for (const project of projects) {
      const result = await projectVersion(name, resolvedChange, project)
      if ('note' in result) return projects.size === 1 ? result : ambiguous
      if (version !== undefined && version !== result.version) return ambiguous
      version = result.version
    }
    return version === undefined ? ambiguous : { version }
  }

  return async (changes: Map<string, Change>, names: string[]) => {
    const multiple = () => ({
      notes: names.map((name) => name + ': version not pinned (multiple-packages)'),
    })
    let version: string | undefined
    for (const name of names) {
      const result = await resolve(name, changes.get(name) as Change)
      if ('note' in result) return names.length === 1 ? { notes: [result.note] } : multiple()
      if (version !== undefined && version !== result.version) return multiple()
      version = result.version
    }
    return { version: version as string }
  }
}
