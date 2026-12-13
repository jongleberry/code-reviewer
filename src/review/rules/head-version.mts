import { posix } from 'node:path'
import { parseYamlConfig } from './yaml-config.mts'

export type Change = {
  path: string
  range?: string
  installed?: string
  importerVersion?: string
  versions: Set<string>
}
type Resolution = { version?: string; note?: string }
type Lock = (name: string, workspace: string, change: Change) => string | undefined
type Package = { version?: string; dependencies?: Record<string, Package> }

function exact(value: unknown): string | undefined {
  return typeof value === 'string'
    ? /^(\d+\.\d+\.\d+(?:-[\w.-]+)?)(?:\(|$)/u.exec(value)?.[1]
    : undefined
}

function npm(text: string): Lock {
  const { packages, dependencies } = JSON.parse(text) as {
    packages?: Record<string, Package>
    dependencies: Record<string, Package>
  }
  if (!packages)
    return (name, _, change) => {
      if (change.range) return exact(dependencies[name]?.version)
      const pending = [dependencies]
      for (const group of pending) {
        const version = exact(group[name]?.version)
        if (version && change.versions.has(version)) return version
        for (const item of Object.values(group)) {
          if (item.dependencies) pending.push(item.dependencies)
        }
      }
      return undefined
    }
  return (name, workspace, change) => {
    const key = 'node_modules/' + name
    const path = change.range ? posix.join(workspace, key) : change.installed
    return exact(((path && packages[path]) || packages[key])?.version)
  }
}

type Importer = Record<string, Record<string, Package | string>>
function pnpm(text: string): Lock {
  const lock = parseYamlConfig(text) as {
    importers?: Record<string, Importer>
    packages?: Record<string, unknown>
    snapshots?: Record<string, unknown>
  }
  const locators = new Set(
    [...Object.keys(lock.packages ?? {}), ...Object.keys(lock.snapshots ?? {})].map(
      (key) => key.replace(/^\//u, '').split('(')[0],
    ),
  )
  function direct(importer: Importer, name: string): string | undefined {
    for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      const entry = importer[section]?.[name]
      if (entry !== undefined) return exact(typeof entry === 'string' ? entry : entry.version)
    }
    return undefined
  }
  const importers = lock.importers ?? { '.': lock as Importer }
  return (name, workspace, change) => {
    if (change.range) return direct(importers[workspace] ?? {}, name)
    // A lockfile-only hunk may omit the workspace key. Match its version against
    // direct resolutions before considering any added package or snapshot keys.
    let matched: string | undefined
    for (const importer of Object.values(importers)) {
      const version = direct(importer, name)
      if (version === undefined) continue
      if (version === change.importerVersion) return version
      if (change.versions.has(version)) matched = version
    }
    return matched ?? [...change.versions].find((v) => locators.has(name + '@' + v))
  }
}

function yarn(text: string): Lock {
  const entries = new Map<string, string>()
  let descriptors: string[] = []
  for (const line of text.split('\n')) {
    if (/^\S.*:$/u.test(line)) descriptors = line.slice(0, -1).replaceAll('"', '').split(', ')
    const version = /^\s+version:?\s+"?([^"\s]+)/u.exec(line)?.[1]
    if (version)
      for (const descriptor of descriptors) entries.set(descriptor.replace('@npm:', '@'), version)
  }
  return (name, _, change) => {
    if (change.range) return exact(entries.get(name + '@' + change.range))
    for (const [descriptor, version] of entries)
      if (descriptor.startsWith(name + '@') && change.versions.has(version)) return exact(version)
    return undefined
  }
}

const formats = new Map<string, (text: string) => Lock>([
  ['pnpm-lock.yaml', pnpm],
  ['package-lock.json', npm],
  ['yarn.lock', yarn],
])

/** Cache each head file and its parsed index for one preparation, including absent files. */
export function headVersion(readHead: (path: string) => Promise<string | undefined>) {
  const cache = new Map<string, Lock | undefined>()
  return async (name: string, change: Change): Promise<Resolution> => {
    const dir = posix.dirname(change.path)
    let root = dir
    for (;;) {
      for (const [file, parse] of formats) {
        const path = posix.join(root, file)
        if (!change.range && change.path !== path) continue
        try {
          if (!cache.has(path)) {
            const text = await readHead(path)
            cache.set(path, text === undefined ? undefined : parse(text))
          }
          const lock = cache.get(path)
          if (!lock) continue
          const version = lock(name, posix.relative(root, dir) || '.', change)
          return version ? { version } : { note: name + ': unresolved in head ' + path }
        } catch {
          return { note: name + ': could not read head ' + path }
        }
      }
      if (root === '.') break
      root = posix.dirname(root)
    }
    if (!change.range) return { note: name + ': missing head lockfile' }
    const version = /^(?:~>?|\^|>=|=)?\s*(\d+\.\d+\.\d+(?:-[\w.-]+)?)(?:\+[\w.-]+)?$/u.exec(
      change.range.trim(),
    )?.[1]
    if (!version)
      return { note: name + ': no head lockfile, cannot pin manifest range ' + change.range }
    return version === change.range
      ? { version }
      : { version, note: name + ': no head lockfile, using manifest range ' + change.range }
  }
}
