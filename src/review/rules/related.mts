import { headVersion, type Change } from './head-version.mts'
import type { RuleReader } from './reader.mts'

export type Candidate = { name: string; reader: RuleReader; codeHint: string }
export type Related = {
  name: string
  packages: string[]
  where: string
  tags?: string[]
  notes?: string[]
}

const MAX_RELATED = 5

const PACKAGE_JSON = /(?:^|\/)package\.json$/u
const FILE_HEADER = /^diff --git (?:"a\/.*"|a\/.*) (?:"b\/(.*)"|b\/(.*))$/u

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

async function packageNames(reader: RuleReader): Promise<string[]> {
  const names: string[] = []
  const files = await reader.list().catch(() => [])
  for (const path of files.filter((file) => PACKAGE_JSON.test(file))) {
    try {
      const { name } = JSON.parse((await reader.read(path)) ?? '') as { name?: unknown }
      if (typeof name === 'string' && name.length > 0) names.push(name)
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

// The patch identifies changed requests and install paths. Only the head resolves them.
function dependencyChanges(diff: string): Map<string, Change> {
  const changes = new Map<string, Change>()
  let path = ''
  let install: string | undefined
  let key: string | undefined
  for (const line of diff.split('\n')) {
    const header = FILE_HEADER.exec(line)
    if (header) path = (header[1] ?? header[2]) as string
    if (!/^[+ ]/u.test(line)) {
      if (!line.startsWith('-')) key = undefined
      continue
    }
    if (!/(?:^|\/)(?:package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock)$/u.test(path)) continue
    const text = line.slice(1).trim()
    const entry =
      /^["']?(?:.*node_modules\/)?(@?[\w.-]+(?:\/[\w.-]+)?)["']?:\s*["']?([~^]?\d+\.\d+\.\d+(?:-[\w.-]+)?)(?=["',\s(]|$)/u.exec(
        text,
      )
    const locator =
      /^["']?(@?[\w.-]+(?:\/[\w.-]+)?)@(\d+\.\d+\.\d+(?:-[\w.-]+)?)(?=["':(]|$)/u.exec(text)
    const value = /^["']?version["']?:?\s+["']?(\d+\.\d+\.\d+(?:-[\w.-]+)?)/u.exec(text)
    const pair = locator ?? entry
    const name = value ? key : pair?.[1]
    const version = value?.[1] ?? pair?.[2]
    if (line.startsWith('+') && name && version) {
      const change: Change = changes.get(name) ?? { path, versions: new Set() }
      if (PACKAGE_JSON.test(path)) {
        change.range = version
        change.path = path
      } else {
        change.lock = path
        change.versions.add(version)
        if (value && path.endsWith('pnpm-lock.yaml')) change.importerVersion = version
        if (value && install && (!change.installed || install === 'node_modules/' + name))
          change.installed = install
      }
      changes.set(name, change)
    }
    if (!value && !text.startsWith('specifier:')) {
      install = /^"([^"]*node_modules\/[^"]+)":/u.exec(text)?.[1]
      key = /^["']?(?:.*node_modules\/)?(@?[\w.-]+(?:\/[\w.-]+)?)(?:@.*)?["']?:\s*\{?$/u.exec(
        text,
      )?.[1]
    }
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
    readHead = async () => undefined,
  }: {
    exclude?: string
    configured?: Set<string>
    readHead?: RuleReader['read'] | undefined
  } = {},
): Promise<Related[]> {
  const lines = contentLines(diff)
  const versions = dependencyChanges(diff)
  const resolve = headVersion(readHead)
  const related: Related[] = []
  let room = MAX_RELATED - configured.size
  for (const candidate of candidates) {
    if (room <= 0 && !configured.has(candidate.name)) continue
    if (candidate.name === exclude) continue
    const packages: string[] = []
    const notes: string[] = []
    const named: string[] = []
    const releases = new Set<string>()
    let where: string | undefined
    for (const name of await packageNames(candidate.reader)) {
      const bump = versions.get(name)
      if (bump) {
        packages.push(name)
        where = bump.path
        const { version, note } = await resolve(name, bump)
        if (note) notes.push(note)
        if (version) {
          named.push(name + '@' + version)
          releases.add('v' + version)
        }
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
    related.push({
      name: candidate.name,
      packages,
      where,
      ...(notes.length && { notes }),
      ...(named.length && { tags: [...named, ...releases] }),
    })
  }
  return related
}
