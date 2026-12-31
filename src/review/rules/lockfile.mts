import type { Bump } from './bumps.mts'
import { parseYamlDocuments } from './yaml-config.mts'

/** Marks entries from pnpm's own environment lockfile, which never pair with the project's. */
export const ENV_PREFIX = 'env\0'
const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']

const pnpmKey = /^\/?((?:@[\w.-]+\/)?[\w.-]+)[@/](.+)$/u

/** What lockfiles say about platform builds: who lists whom, and which packages are OS or CPU bound. */
export type PlatformFacts = { listed: Set<string>; restricted: Set<string> }

export type LockfileSink = {
  add: (key: string, name: string, raw: unknown, prefix: string) => void
  privateNames: Set<string>
  platform: PlatformFacts
}

export function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/**
 * A pnpm lockfile is up to two documents: an optional environment lockfile (the package manager and
 * config dependencies) and the project's. The same package may be in both at different versions.
 */
function pnpmDocuments(text: string) {
  const documents = parseYamlDocuments(text).map((value) => {
    const data = record(value)
    const env = Object.values(record(data.importers)).some((importer) => {
      const keys = record(importer)
      return 'packageManagerDependencies' in keys || 'configDependencies' in keys
    })
    return { data, prefix: env ? ENV_PREFIX : '' }
  })
  if (new Set(documents.map((item) => item.prefix)).size < documents.length)
    throw new Error('Unexpected pnpm lockfile documents')
  return documents
}

function platformFacts(
  facts: PlatformFacts,
  name: string,
  version: unknown,
  entry: Record<string, unknown>,
) {
  if (entry.os || entry.cpu) facts.restricted.add(name + '@' + String(version))
  for (const [child, spec] of Object.entries(record(entry.optionalDependencies))) {
    if (spec === version) facts.listed.add(name + ' ' + child + '@' + String(version))
  }
}

/** Reads the versions a `package.json`, npm lockfile or pnpm lockfile states. */
export function readPackages(path: string, text: string, sink: LockfileSink) {
  const pnpm = path.endsWith('pnpm-lock.yaml')
  const documents = pnpm ? pnpmDocuments(text) : [{ data: record(JSON.parse(text)), prefix: '' }]
  for (const { data, prefix } of documents) {
    function direct(project: string, manifest: Record<string, unknown>) {
      for (const section of sections) {
        for (const [name, entry] of Object.entries(record(manifest[section]))) {
          sink.add(project + ':' + name, name, record(entry).version ?? entry, prefix)
        }
      }
    }
    if (pnpm || !data.packages) direct('.', data)
    for (const [project, importer] of Object.entries(record(data.importers)))
      direct(project, record(importer))
    for (const [key, entry] of Object.entries(record(data.packages))) {
      const pkg = record(entry)
      if (pnpm) {
        const match = pnpmKey.exec(key)
        if (!match?.[1]) continue
        sink.add(key, match[1], match[2], prefix)
        platformFacts(sink.platform, match[1], (match[2] as string).split('(')[0], pkg)
      } else {
        const name = /(?:^|\/)node_modules\/((?:@[\w.-]+\/)?[\w.-]+)$/u.exec(key)?.[1]
        if (!name) continue
        const actual = typeof pkg.name === 'string' ? pkg.name : name
        if (
          typeof pkg.resolved === 'string' &&
          !pkg.resolved.startsWith('https://registry.npmjs.org/')
        )
          sink.privateNames.add(actual)
        sink.add(key, actual, pkg.version, prefix)
        platformFacts(sink.platform, actual, pkg.version, pkg)
      }
    }
    // pnpm 9 and later keeps dependencies under `snapshots`. Its keys carry peer suffixes, so they
    // never pair versions.
    for (const [key, entry] of Object.entries(record(data.snapshots))) {
      const match = pnpmKey.exec(key)
      if (match?.[1])
        platformFacts(sink.platform, match[1], (match[2] as string).split('(')[0], record(entry))
    }
  }
}

/**
 * Drops each platform build upgraded in step with its package, which adds no changelog of its own.
 * A platform build is restricted by OS or CPU, and its package lists it as an optional dependency
 * pinned to the package's own version, both before and after the upgrade.
 */
export function withoutPlatformBuilds(bumps: Bump[], facts: PlatformFacts): Bump[] {
  return bumps.filter(
    (child) =>
      child.action ||
      !bumps.some(
        (parent) =>
          !parent.action &&
          parent.old === child.old &&
          parent.next === child.next &&
          [child.old, child.next].every((version) => {
            const id = child.name + '@' + version
            return facts.restricted.has(id) && facts.listed.has(parent.name + ' ' + id)
          }),
      ),
  )
}
