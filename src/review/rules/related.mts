import { dependencyChanges, FILE_HEADER, PACKAGE_JSON } from './dependency-changes.mts'
import { headVersion } from './head-version.mts'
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

/** Match changed dependencies, imports and workflow actions in candidate order. */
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
