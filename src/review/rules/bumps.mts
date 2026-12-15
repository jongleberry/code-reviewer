import { compareRefs, versionOf } from './changelog-versions.mts'
import { parseDocument } from '../../../vendor/yaml.mjs'
import type { StageInput } from './stage.mts'
import { parseYamlConfig } from './yaml-config.mts'

export type Bump = { name: string; action: boolean; old: string; next: string }
type Versions = Map<string, { name: string; version: string; scope?: string }>
const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
const dependencyFile =
  /(?:^|\/)(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock)$/u

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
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
    // Preserve the version comments on SHA pins before parsing workflow data.
    const yaml = text.replace(
      /(@)[a-f\d]{40}(['"]?)[ \t]+#[ \t]*(v?\d[\w.+-]*)[^\r\n]*/giu,
      '$1$3$2',
    )
    const document = parseDocument(yaml)
    if (document.errors.length) throw new Error('Malformed workflow')
    const jobs = record(record(document.toJS({ maxAliasCount: 50 })).jobs)
    for (const [jobId, value] of Object.entries(jobs)) {
      const job = record(value)
      for (const step of Array.isArray(job.steps) ? job.steps.map(record) : [job]) {
        if (typeof step.uses !== 'string') continue
        const match = /^([\w.-]+\/[\w.-]+)(\/[\w./-]+)?@v?(.+)$/u.exec(step.uses)
        if (!match) continue
        const name = match[1] as string
        const tag = match[3] as string
        if (!versionOf(tag)) continue
        const scope = JSON.stringify([jobId, name, match[2]])
        const key = scope + '@' + tag
        const count = counts.get(key) ?? 0
        counts.set(key, count + 1)
        result.set(
          typeof step.id === 'string' ? JSON.stringify([scope, step.id]) : key + '#' + count,
          { name, version: tag, scope },
        )
      }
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
  const versions = new Map<string, { name: string; values: Set<string> }>()
  for (const [key, { name, version, scope }] of a) {
    if (b.has(key)) continue
    const group = versions.get(scope ?? name) ?? { name, values: new Set<string>() }
    group.values.add(version)
    versions.set(scope ?? name, group)
  }
  return versions
}

export async function bumps(input: StageInput, missing: string[]): Promise<Bump[]> {
  const { readBase, readHead } = input
  if (!readBase || !readHead) return []
  const changes = new Map<string, Bump>()
  const manifests: { path: string; key: string; bump: Bump }[] = []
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
      const root = path.slice(0, path.lastIndexOf('/') + 1)
      function add(name: string, old: string, next: string) {
        if (!manifest && !action) locked.add(root + ':' + name)
        if (compareRefs(old, next) >= 0) return
        const key = name + ':' + old + ':' + next
        const bump = { name, action, old, next }
        if (manifest) manifests.push({ path, key, bump })
        else changes.set(key, bump)
      }
      for (const [key, { name, version }] of after) {
        const previous = before.get(key)
        if (previous?.name === name) add(name, previous.version, version)
      }
      const added = unmatched(after, before)
      for (const [scope, { name, values: removed }] of unmatched(before, after)) {
        const values = added.get(scope)?.values
        if (!values) continue
        if (action ? removed.size > 1 && values.size > 1 : removed.size > 1 || values.size > 1) {
          if (!action) locked.add(root + ':' + name)
          missing.push(name + ': could not pair changed versions')
          continue
        }
        for (const old of removed) for (const next of values) add(name, old, next)
      }
    } catch {
      missing.push('Changelogs: could not read versions in ' + JSON.stringify(path))
    }
  }
  for (const { path, key, bump } of manifests) {
    const covered = Array.from(path.matchAll(/^|\//gu), (m) =>
      path.slice(0, m.index + m[0].length),
    ).some((root) => locked.has(root + ':' + bump.name))
    if (!covered) changes.set(key, bump)
  }
  const items = [...changes.values()]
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
