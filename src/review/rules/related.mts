import { posix } from 'node:path'
import { headVersion, type Change } from './head-version.mts'
import type { RuleReader } from './reader.mts'

export type Candidate = { name: string; reader: RuleReader; codeHint: string }
export type Related = {
  name: string
  packages: string[]
  where: string
  pin?: { name: string; tags: string[]; baseTags?: string[] }
  notes?: string[]
}

const MAX_RELATED = 5
const PACKAGE_JSON = /(?:^|\/)package\.json$/u
const FILE_HEADER = /^diff --git (?:"a\/.*"|a\/.*) (?:"b\/(.*)"|b\/(.*))$/u

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

async function packageNames(reader: RuleReader): Promise<Set<string>> {
  const names = new Set<string>()
  const files = await reader.list().catch(() => [])
  for (const path of files.filter((file) => PACKAGE_JSON.test(file))) {
    try {
      const { name } = JSON.parse((await reader.read(path)) ?? '') as { name?: unknown }
      if (typeof name === 'string' && /^(?:@[\w.-]+\/)?[\w.-]+$/u.test(name)) names.add(name)
    } catch {
      // A missing or malformed package.json names nothing.
    }
  }
  return names
}

type Line = { path: string; text: string }

/** Content lines (`+`, `-`, or space; not file headers) with the file they belong to. */
function contentLines(diff: string): Line[] {
  const lines: Line[] = []
  let path = ''
  for (const text of diff.split('\n')) {
    const header = FILE_HEADER.exec(text)
    if (header !== null) path = (header[1] ?? header[2]) as string
    else if (/^[-+ ]/u.test(text) && !text.startsWith('+++') && !text.startsWith('---')) {
      lines.push({ path, text })
    }
  }
  return lines
}

// The patch identifies packages and projects only. Never render its values as policy.
function dependencyChanges(diff: string): Map<string, Change> {
  const changes = new Map<string, Change>()
  let path = ''
  let key: string | undefined
  let project: string | undefined
  let importers: boolean | undefined
  for (const line of diff.split('\n')) {
    const header = FILE_HEADER.exec(line)
    if (header) path = (header[1] ?? header[2]) as string
    if (!/^[+ ]/u.test(line)) {
      if (!line.startsWith('-')) {
        key = project = undefined
        importers = undefined
      }
      continue
    }
    if (!/(?:^|\/)(?:package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock)$/u.test(path)) continue
    const raw = line.slice(1)
    const text = raw.trim()
    if (path.endsWith('pnpm-lock.yaml')) {
      if (/^\S/u.test(raw)) importers = text === 'importers:'
      if (!importers) project = undefined
      else if (/^  \S/u.test(raw))
        project = posix.join(posix.dirname(path), text.slice(0, -1).replace(/["']/gu, ''))
    }
    const value = /^["']?version["']?:?\s+["']?\d/u.test(text)
    if (!value && !text.startsWith('specifier:')) {
      key = /^["']?(?:.*node_modules\/)?(@?[\w.-]+(?:\/[\w.-]+)?)(?:@.*)?["']?:\s*\{?$/u.exec(
        text,
      )?.[1]
      if (path.endsWith('package-lock.json')) {
        const install = /^"((?:.*\/)?)node_modules\/[^"]+":/u.exec(text)
        project = install
          ? posix.join(posix.dirname(path), (install[1] as string).slice(0, -1))
          : undefined
      }
    }
    if (!line.startsWith('+')) continue
    const entry = /^["']?\/?(@?[\w.-]+(?:\/[\w.-]+)?)(?:["']?:\s*["']?[~^<>=\s]*|@)\d/u.exec(text)
    const name = value ? key : entry?.[1]
    if (!name) continue
    const change = changes.get(name) ?? {
      projects: new Set<string>(),
      locks: new Set<string>(),
      manifest: false,
      unidentified: new Set<string>(),
    }
    if (PACKAGE_JSON.test(path)) {
      change.manifest = true
      change.projects.add(posix.dirname(path))
    } else {
      change.locks.add(path)
      if (
        importers !== false &&
        project === undefined &&
        path.endsWith('pnpm-lock.yaml') &&
        (value || /^      \S/u.test(raw))
      )
        change.unidentified.add(path)
      if (project !== undefined && !project.split('/').includes('node_modules'))
        change.projects.add(project)
    }
    changes.set(name, change)
  }
  return changes
}

/**
 * Candidate repositories whose published packages the diff imports or bumps, or
 * whose `owner/name` a workflow `uses:`; at most five, in candidate order.
 */
export async function findRelated(
  candidates: readonly Candidate[],
  diff: string,
  {
    exclude,
    configured = new Set<string>(),
    readBase,
    readHead = async () => undefined,
  }: {
    exclude?: string
    configured?: Set<string>
    readBase?: RuleReader['read'] | undefined
    readHead?: RuleReader['read'] | undefined
  } = {},
): Promise<Related[]> {
  const lines = contentLines(diff)
  const versions = dependencyChanges(diff)
  const previous = readBase && headVersion(readBase)
  const resolve = headVersion(readHead)
  const related: Related[] = []
  let room = MAX_RELATED - configured.size
  for (const candidate of candidates) {
    if (room <= 0 && !configured.has(candidate.name)) continue
    if (candidate.name === exclude) continue
    const packages: string[] = []
    const notes: string[] = []
    const changed: string[] = []
    let pin: Related['pin']
    let where: string | undefined
    for (const name of await packageNames(candidate.reader)) {
      if (versions.has(name)) {
        packages.push(name)
        changed.push(name)
        where = 'dependency change'
        continue
      }
      const spec = new RegExp(`['"]${escape(name)}(?:/[^'"]*)?['"]`, 'u')
      const hit = lines.find((line) => spec.test(line.text))
      if (hit === undefined) continue
      packages.push(name)
      where ??= hit.path
    }
    const uses = new RegExp(`uses:\\s*['"]?[\\w.-]+/${escape(candidate.name)}(?:[/@'"\\s]|$)`, 'u')
    const action = lines.find((line) => uses.test(line.text))
    if (action !== undefined) where ??= action.path
    if (where === undefined) continue
    if (!configured.has(candidate.name)) room--
    if (changed.length) {
      const result = await resolve(versions, changed)
      if ('notes' in result) notes.push(...result.notes)
      else {
        const name = changed.join(', ')
        const tags = (version: string) => [
          ...changed.map((pkg) => pkg + '@' + version),
          'v' + version,
        ]
        pin = { name, tags: tags(result.version) }
        if (previous) {
          const base = await previous(versions, changed)
          if ('notes' in base) {
            for (const note of base.notes) notes.push('Release diff skipped at base: ' + note)
          } else if (base.version === result.version)
            notes.push(name + ': release version unchanged')
          else pin.baseTags = tags(base.version)
        }
      }
    }
    related.push({
      name: candidate.name,
      packages,
      where,
      ...(notes.length && { notes }),
      ...(pin && { pin }),
    })
  }
  return related
}
