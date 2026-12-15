import { compare, valid } from '../../../vendor/semver.mjs'
import type { StageInput } from './stage.mts'
import { parseYamlConfig } from './yaml-config.mts'

export type Bump = { name: string; action: boolean; old: string; next: string }
type Versions = Map<string, { name: string; version: string }>
const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
const dependencyFile =
  /(?:^|\/)(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock)$/u

export function versionOf(text: string): string | undefined {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?([-+].*)?$/u.exec(text)
  if (!match) return undefined
  return (
    valid([match[1], match[2] ?? '0', match[3] ?? '0'].join('.') + (match[4] ?? '')) ?? undefined
  )
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

// A rolling action tag covers its release series, including later patches.
export function compareRefs(a: string, b: string) {
  const left = versionOf(a) as string
  const right = versionOf(b) as string
  const rolling = /^\d+(?:\.\d+)?$/u
  if (rolling.test(b) && a.startsWith(b + '.')) return -1
  if (rolling.test(a) && b.startsWith(a + '.')) return 1
  return compare(left, right)
}

function versions(
  path: string,
  text: string,
  action: boolean,
  privateNames: Set<string>,
): Versions {
  const result: Versions = new Map()
  function add(key: string, name: string, raw: unknown) {
    if (!/^(?:@[\w.-]+\/)?[\w.-]+$/u.test(name) || typeof raw !== 'string') return
    const version = versionOf(raw.replace(/^[~^=]\s*/u, '').split('(')[0] as string)
    if (version) result.set(key, { name, version })
  }
  if (action) {
    const counts = new Map<string, number>()
    for (const match of text.matchAll(
      /^\s*(?:-\s*)?uses:\s*['"]?([\w.-]+\/[\w.-]+)(?:\/[\w./-]+)?@([^'"\s#]+)['"]?(?:[ \t]+#[ \t]*(v?\d[\w.+-]*))?/gmu,
    )) {
      const name = match[1] as string
      const ref = match[2] as string
      const tag = (/^[a-f\d]{40}$/iu.test(ref) && match[3] ? match[3] : ref).replace(/^v/u, '')
      if (!versionOf(tag)) continue
      const key = name + '@' + tag
      const count = counts.get(key) ?? 0
      counts.set(key, count + 1)
      result.set(key + '#' + count, { name, version: tag })
    }
    return result
  }
  if (path.endsWith('yarn.lock')) {
    let selectors: string[] = []
    for (const line of text.split('\n')) {
      if (/^\S/u.test(line))
        selectors = line.replace(/["']/gu, '').replace(/:$/u, '').split(/,\s*/u)
      const value = /^\s+version:?\s+["']?([^"'\s]+)/u.exec(line)?.[1]
      if (!value) continue
      for (const key of selectors) {
        const name = /^((?:@[\w.-]+\/)?[\w.-]+)@/u.exec(key)?.[1]
        if (name) add(key, name, value)
      }
    }
    return result
  }
  const pnpm = path.endsWith('pnpm-lock.yaml')
  const data = record(pnpm ? parseYamlConfig(text) : JSON.parse(text))
  function direct(project: string, manifest: Record<string, unknown>) {
    for (const section of sections) {
      for (const [name, entry] of Object.entries(record(manifest[section]))) {
        add(project + ':' + name, name, record(entry).version ?? entry)
      }
    }
  }
  if (pnpm || !data.packages) direct('.', data)
  for (const [project, importer] of Object.entries(record(data.importers)))
    direct(project, record(importer))
  for (const [key, entry] of Object.entries(record(data.packages))) {
    if (pnpm) {
      const match = /^\/?((?:@[\w.-]+\/)?[\w.-]+)[@/](.+)$/u.exec(key)
      if (match?.[1]) add(key, match[1], match[2])
    } else {
      const name = /(?:^|\/)node_modules\/((?:@[\w.-]+\/)?[\w.-]+)$/u.exec(key)?.[1]
      if (!name) continue
      const pkg = record(entry)
      const actual = typeof pkg.name === 'string' ? pkg.name : name
      if (
        typeof pkg.resolved === 'string' &&
        !pkg.resolved.startsWith('https://registry.npmjs.org/')
      )
        privateNames.add(actual)
      add(key, actual, pkg.version)
    }
  }
  return result
}

// Lockfile keys can include the version. Cancel unchanged occurrences before pairing the remaining versions.
function unmatched(a: Versions, b: Versions) {
  const versions = new Map<string, string[]>()
  for (const [key, { name, version }] of a) {
    if (b.has(key)) continue
    const values = versions.get(name) ?? []
    values.push(version)
    versions.set(name, values)
  }
  return versions
}

export async function bumps(input: StageInput, missing: string[]): Promise<Bump[]> {
  const { readBase, readHead } = input
  if (!readBase || !readHead) return []
  const changes = new Map<string, Bump>()
  const manifests = new Map<string, Bump>()
  const locked = new Set<string>()
  const privateNames = new Set<string>()
  for (const path of input.changedPaths) {
    const action = /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(path)
    if (!action && !dependencyFile.test(path)) continue
    try {
      const [base, head] = await Promise.all([readBase(path), readHead(path)])
      if (base === undefined || head === undefined) {
        missing.push('Changelogs: missing base or head for ' + JSON.stringify(path))
        continue
      }
      const before = versions(path, base, action, privateNames)
      const after = versions(path, head, action, privateNames)
      const manifest = /(?:^|\/)package\.json$/u.test(path)
      function add(name: string, old: string, next: string) {
        if (!manifest && !action) locked.add(name)
        const target = manifest ? manifests : changes
        if (compareRefs(old, next) < 0)
          target.set(name + ':' + old + ':' + next, { name, action, old, next })
      }
      for (const [key, { name, version }] of after) {
        const previous = before.get(key)
        if (previous?.name === name) add(name, previous.version, version)
      }
      const added = unmatched(after, before)
      for (const [name, removed] of unmatched(before, after)) {
        const values = added.get(name)
        if (values?.length !== removed.length) continue
        for (const [i, old] of removed.entries()) add(name, old, values[i] as string)
      }
    } catch {
      missing.push('Changelogs: could not read versions in ' + JSON.stringify(path))
    }
  }
  const items = [
    ...changes.values(),
    ...[...manifests.values()].filter((item) => !locked.has(item.name)),
  ]
  if (!items.some((item) => !item.action)) return items
  // Never send names routed to another registry to public npm.
  const scopes = new Set<string>()
  try {
    for (const config of await Promise.all([readBase('.npmrc'), readHead('.npmrc')])) {
      for (const match of (config ?? '').matchAll(/^\s*(?:(@[^:\s]+):)?registry\s*=\s*(\S+)/gmu)) {
        const registry = (match[2] as string).replace(/^(['"])(.*)\1$/u, '$2')
        if (!/^https:\/\/registry\.npmjs\.org\/?$/iu.test(registry)) scopes.add(match[1] ?? '*')
      }
    }
  } catch {
    scopes.add('*')
  }
  return items.filter(({ name, action }) => {
    if (
      action ||
      (!privateNames.has(name) && !scopes.has('*') && !scopes.has(name.split('/')[0] as string))
    )
      return true
    missing.push(name + ': public npm registry not confirmed')
    return false
  })
}
