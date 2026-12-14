import { posix } from 'node:path'
import type { Change } from './head-version.mts'

export const PACKAGE_JSON = /(?:^|\/)package\.json$/u
export const FILE_HEADER = /^diff --git (?:"a\/.*"|a\/.*) (?:"b\/(.*)"|b\/(.*))$/u

// The patch identifies packages and projects only. Never render its values as policy.
export function dependencyChanges(diff: string): Map<string, Change> {
  const changes = new Map<string, Change>()
  let path = ''
  let key: string | undefined
  let project: string | undefined
  let workspace: string | undefined
  let packages = false
  let importers: boolean | undefined
  for (const line of diff.split('\n')) {
    const header = FILE_HEADER.exec(line)
    if (header) path = (header[1] ?? header[2]) as string
    if (!/^[+ ]/u.test(line)) {
      if (!line.startsWith('-')) {
        key = project = workspace = undefined
        packages = false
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
    const npm = path.endsWith('package-lock.json')
    if (npm && /^ {0,4}\S/u.test(raw)) {
      if (/^ {0,2}\S/u.test(raw)) packages = text === '"packages": {'
      workspace = packages ? /^    "([^"\\]*)":\s*\{/u.exec(raw)?.[1] : undefined
    }
    const specifier = path.endsWith('pnpm-lock.yaml') && text.startsWith('specifier:')
    const value = /^["']?version["']?:?\s+["']?\d/u.test(text)
    if (!value && !specifier) {
      key = /^["']?(?:.*node_modules\/)?(@?[\w.-]+(?:\/[\w.-]+)?)(?:@.*)?["']?:\s*\{?$/u.exec(
        text,
      )?.[1]
      if (npm) {
        const install = /^"((?:.*\/)?)node_modules\/[^"]+":/u.exec(text)
        project = install
          ? posix.join(posix.dirname(path), (install[1] as string).slice(0, -1))
          : undefined
      }
    }
    if (!line.startsWith('+')) continue
    const entry = /^["']?\/?(@?[\w.-]+(?:\/[\w.-]+)?)(?:["']?:\s*["']?[~^<>=\s]*|@)\d/u.exec(text)
    const name = value || specifier ? key : entry?.[1]
    if (!name) continue
    const change = changes.get(name) ?? {
      uncertain: false,
      projects: new Set<string>(),
      locks: new Map<string, Set<string>>(),
      unidentified: new Set<string>(),
    }
    if (PACKAGE_JSON.test(path)) {
      change.projects.add(posix.dirname(path))
    } else {
      if (npm && !value) {
        if (workspace === undefined || workspace.split('/').includes('node_modules'))
          change.uncertain = true
        else project = posix.join(posix.dirname(path), workspace)
      }
      if (specifier && project === undefined) change.uncertain = true
      const owners = change.locks.get(path) ?? new Set<string>()
      change.locks.set(path, owners)
      if (
        importers !== false &&
        project === undefined &&
        path.endsWith('pnpm-lock.yaml') &&
        (value || /^      \S/u.test(raw))
      )
        change.unidentified.add(path)
      if (project !== undefined && !project.split('/').includes('node_modules')) {
        change.projects.add(project)
        owners.add(project)
      }
    }
    changes.set(name, change)
  }
  return changes
}
