import { lstatSync, mkdirSync, readdirSync, rmSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { createCommandRunner } from '../../gh-cli/index.mts'
import { exclusions } from './archive-exclusions.mts'
import type { Related } from './related.mts'
import { stageRelease } from './release-diff.mts'
import { gitReader, type RuleReader } from './reader.mts'

const timeoutMs = 30_000
const git = createCommandRunner(
  'git',
  undefined,
  (env) => ({ ...env, GIT_TERMINAL_PROMPT: '0' }),
  timeoutMs,
)
const tar = createCommandRunner('tar', undefined, undefined, timeoutMs)

export type Clone = { dir: string; ref: string }
type Snapshot = { reader: RuleReader; refLabel: string; codeHint: string }

/** Never follow a replaced rules directory during cleanup. */
export function clearLinkedCode(out: string): void {
  const rules = join(out, 'rules')
  if (lstatSync(rules, { throwIfNoEntry: false })?.isDirectory())
    rmSync(join(rules, 'linked'), { recursive: true, force: true })
}

// Recursive readdir can descend through directory links before we unlink them.
function removeLinks(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isSymbolicLink()) unlinkSync(path)
    else if (entry.isDirectory()) removeLinks(path)
  }
}

function exportFailure(step: string, error: unknown): string {
  if (error instanceof Error) {
    if ('killed' in error && error.killed) return `${step} timed out after ${timeoutMs} ms`
    if ('code' in error && typeof error.code === 'number')
      return `${step} exited with code ${error.code}`
    if ('code' in error && typeof error.code === 'string') return `${step} failed (${error.code})`
  }
  return `${step} failed: ${String(error).slice(0, 200)}`
}

async function exportCode(dir: string, sha: string, dest: string): Promise<void> {
  const archive = join(dest, '..', 'snapshot.tar')
  let step = 'create destination'
  try {
    mkdirSync(dest, { recursive: true })
    step = 'git archive'
    await git([
      '-C',
      dir,
      'archive',
      '--format=tar',
      '--output',
      archive,
      sha,
      '--',
      '.',
      ...exclusions,
    ])
    step = 'tar'
    await tar(['-xf', archive, '--no-same-owner', '-C', dest])
    step = 'remove symlinks'
    removeLinks(dest)
  } catch (error) {
    throw new Error(exportFailure(step, error), { cause: error })
  } finally {
    if (lstatSync(archive, { throwIfNoEntry: false })?.isFile()) rmSync(archive, { force: true })
  }
}

const fetchFlags = [
  '--no-tags',
  '--no-prune',
  '--no-prune-tags',
  '--refmap=',
  '--no-recurse-submodules',
  '--no-write-fetch-head',
]

// Grouped pins list each package tag followed by the shared release tag.
function releaseTag(tags: string[], refs: Map<string, string>) {
  if (tags.length <= 2) return tags.find((tag) => refs.has(tag))
  const shared = tags.at(-1) as string
  if (refs.has(shared)) return shared
  const commit = (tag: string) => refs.get(tag + '^{}') ?? refs.get(tag)
  const first = tags[0] as string
  const sha = commit(first)
  return sha && tags.slice(1, -1).every((tag) => commit(tag) === sha) ? first : undefined
}

/** Keep the rules and code on one commit without writing tags into the user's clone. */
export async function stageClone(
  out: string,
  name: string,
  clone: Clone,
  warnings: string[],
  pin?: Related['pin'],
  tree: 'tree' | 'consumer-tree' = 'tree',
): Promise<Snapshot> {
  const { dir } = clone
  const tags = pin?.tags ?? []
  let ref = clone.ref
  let stale = false
  let tag: string | undefined
  const fetch = async (source: string) => git(['-C', dir, 'fetch', ...fetchFlags, 'origin', source])
  let baseObject: string | undefined
  let object: string | undefined
  try {
    const patterns = [...tags, ...(pin?.baseTags ?? [])].flatMap((name) => [
      'refs/tags/' + name,
      'refs/tags/' + name + '^{}',
    ])
    const head = await git(['-C', dir, 'ls-remote', '--symref', 'origin', 'HEAD', ...patterns])
    const refs = new Map(
      Array.from(head.matchAll(/^([a-f0-9]+)\trefs\/tags\/(.+)$/gmu), (m) => [
        m[2] as string,
        m[1] as string,
      ]),
    )
    tag = releaseTag(tags, refs)
    if (tag) {
      object = refs.get(tag) as string
      await fetch(object)
      const baseTag = releaseTag(pin?.baseTags ?? [], refs)
      if (baseTag) baseObject = refs.get(baseTag)
    } else {
      const branch = /^ref: refs\/heads\/(.+)\tHEAD$/mu.exec(head)?.[1]
      if (!branch) throw new Error('No default branch')
      ref = 'origin/' + branch
      await fetch(`+refs/heads/${branch}:refs/remotes/${ref}`)
    }
  } catch {
    stale = true
    object = undefined
    tag = undefined
  }
  if (pin && !tag)
    warnings.push(`${pin.name}: version not pinned (${stale ? 'lookup-failed' : 'no-tag'})`)
  const code = 'linked/' + name + '/' + tree
  const dest = resolve(out, 'rules', code)
  let sha: string
  try {
    // HEAD alone could be a developer's topic branch. Never present it as the default.
    if (!object && !ref.startsWith('origin/')) throw new Error('No local default ref')
    sha = (
      await git(['-C', dir, 'rev-parse', '--verify', `${object ?? 'refs/remotes/' + ref}^{commit}`])
    ).trim()
  } catch {
    warnings.push(
      `${name}: could not resolve the default branch after fetch. No linked code or rules available.`,
    )
    return {
      reader: {
        label: 'unavailable default branch',
        list: async () => [],
        read: async () => undefined,
      },
      refLabel: 'default branch unavailable',
      codeHint: 'unavailable',
    }
  }
  if (stale)
    warnings.push(`${name}: fetch failed. Using local ${ref} at ${sha}, which may be stale.`)
  const label = tag ? 'tag ' + tag : 'default branch ' + ref
  const source = { reader: gitReader(dir, sha, git), refLabel: `${label} at ${sha}` }
  let release = ''
  if (tag && pin?.baseTags) {
    if (!baseObject) warnings.push(pin.name + ': release diff skipped (no-base-tag)')
    else {
      try {
        await fetch(baseObject)
        release = await stageRelease(out, name, dir, baseObject, sha)
      } catch {
        warnings.push(pin.name + ': release diff skipped (release-diff-failed)')
      }
    }
  }
  try {
    await exportCode(dir, sha, dest)
    return { ...source, codeHint: JSON.stringify(code + '/') + release }
  } catch (error) {
    rmSync(dest, { recursive: true, force: true })
    warnings.push(
      `${name}: could not export ${tag ?? ref} at ${sha}: ${String(error)}. Linked code unavailable.`,
    )
    return { ...source, codeHint: 'unavailable' + release }
  }
}
