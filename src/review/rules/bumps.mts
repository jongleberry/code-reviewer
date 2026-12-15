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

function versions(path: string, text: string, action: boolean): Versions {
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
      const count = counts.get(name) ?? 0
      counts.set(name, count + 1)
      const version = versionOf(/^[a-f\d]{40}$/iu.test(ref) && match[3] ? match[3] : ref)
      if (version) result.set(name + '#' + count, { name, version })
    }
    return result
  }
  if (path.endsWith('yarn.lock')) {
    let name: string | undefined
    for (const line of text.split('\n')) {
      if (/^\S/u.test(line)) name = /^["']?((?:@[\w.-]+\/)?[\w.-]+)@/u.exec(line)?.[1]
      const value = /^\s+version:?\s+["']?([^"'\s]+)/u.exec(line)?.[1]
      if (name && value) add(name + '@' + value, name, value)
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
      if (name) add(key, name, record(entry).version)
    }
  }
  return result
}

// Lockfile keys can include the version. Pair only unique removals and additions.
function unmatched(a: Versions, b: Versions) {
  const versions = new Map<string, Set<string>>()
  for (const [key, { name, version }] of a) {
    if (b.has(key)) continue
    const values = versions.get(name) ?? new Set<string>()
    values.add(version)
    versions.set(name, values)
  }
  return versions
}

export async function bumps(input: StageInput, missing: string[]): Promise<Bump[]> {
  const { readBase, readHead } = input
  if (!readBase || !readHead) return []
  const changes = new Map<string, Bump>()
  for (const path of input.changedPaths) {
    const action = /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(path)
    if (!action && !dependencyFile.test(path)) continue
    try {
      const [base, head] = await Promise.all([readBase(path), readHead(path)])
      if (base === undefined || head === undefined) {
        missing.push('Changelogs: missing base or head for ' + JSON.stringify(path))
        continue
      }
      const before = versions(path, base, action)
      const after = versions(path, head, action)
      function add(name: string, old: string, next: string) {
        if (compare(old, next) < 0)
          changes.set(name + ':' + old + ':' + next, { name, action, old, next })
      }
      for (const [key, { name, version }] of after) {
        const previous = before.get(key)
        if (previous) add(name, previous.version, version)
      }
      const added = unmatched(after, before)
      for (const [name, removed] of unmatched(before, after)) {
        const values = added.get(name)
        if (removed.size === 1 && values?.size === 1)
          add(name, [...removed][0] as string, [...values][0] as string)
      }
    } catch {
      missing.push('Changelogs: could not read versions in ' + JSON.stringify(path))
    }
  }
  return [...changes.values()]
}
