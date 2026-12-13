import type { RuleReader } from './reader.mts'

export type Candidate = { name: string; reader: RuleReader; codeHint: string }
export type Related = { name: string; packages: string[]; where: string; tags?: string[] }

export const MAX_RELATED = 5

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

// Only added versions can pin a snapshot. A lockfile can put the package key in context.
function dependencyVersions(diff: string): Map<string, { path: string; version: string }> {
  const nested = new Map<string, { path: string; version: string }>()
  const resolved = new Map<string, { path: string; version: string }>()
  const requested = new Map<string, { path: string; version: string }>()
  const pinned = new Map<string, { path: string; version: string }>()
  let path = ''
  let transitive = false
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
      /^["']?(?:.*node_modules\/)?(@?[\w.-]+(?:\/[\w.-]+)?)["']?:\s*["']?[~^]?(\d+\.\d+\.\d+(?:-[\w.-]+)?)(?=["',\s(]|$)/u.exec(
        text,
      )
    const locator =
      /^["']?(@?[\w.-]+(?:\/[\w.-]+)?)@(\d+\.\d+\.\d+(?:-[\w.-]+)?)(?=["':(]|$)/u.exec(text)
    const value = /^["']?version["']?:?\s+["']?(\d+\.\d+\.\d+(?:-[\w.-]+)?)/u.exec(text)
    const pair = locator ?? entry
    const name = value ? key : pair?.[1]
    const version = value?.[1] ?? pair?.[2]
    if (line.startsWith('+') && name && version) {
      const hit = { path, version }
      if (value && transitive) nested.set(name, hit)
      else if (value || locator) resolved.set(name, hit)
      else if (PACKAGE_JSON.test(path) && !/[~^]/u.test(text)) pinned.set(name, hit)
      else requested.set(name, hit)
    }
    if (!value && !text.startsWith('specifier:')) {
      transitive = /node_modules\/.*\/node_modules\//u.test(text)
      key = /^["']?(?:.*node_modules\/)?(@?[\w.-]+(?:\/[\w.-]+)?)(?:@.*)?["']?:\s*\{?$/u.exec(
        text,
      )?.[1]
    }
  }
  return new Map([...requested, ...nested, ...resolved, ...pinned])
}

/**
 * Candidate repositories whose published packages the diff imports or bumps, or
 * whose `owner/name` a workflow `uses:`; at most five, in candidate order.
 */
export async function findRelated(
  candidates: readonly Candidate[],
  diff: string,
  exclude = '',
  max = MAX_RELATED,
  configured = new Set<string>(),
): Promise<Related[]> {
  const lines = contentLines(diff)
  const versions = dependencyVersions(diff)
  const related: Related[] = []
  let room = max - configured.size
  for (const candidate of candidates) {
    if (room <= 0 && !configured.has(candidate.name)) continue
    if (candidate.name === exclude) continue
    const packages: string[] = []
    const named: string[] = []
    const releases = new Set<string>()
    let where: string | undefined
    for (const name of await packageNames(candidate.reader)) {
      const bump = versions.get(name)
      if (bump) {
        packages.push(name)
        where = bump.path
        named.push(name + '@' + bump.version)
        releases.add('v' + bump.version)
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
      ...(named.length && { tags: [...named, ...releases] }),
    })
  }
  return related
}
