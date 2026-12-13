import { lstatSync, mkdirSync, readdirSync, rmSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { createCommandRunner } from '../../gh-cli/index.mts'
import { gitReader, type RuleReader } from './reader.mts'

const git = createCommandRunner(
  'git',
  undefined,
  (env) => ({ ...env, GIT_TERMINAL_PROMPT: '0' }),
  30000,
)
const tar = createCommandRunner('tar', undefined, undefined, 30000)

export type Clone = { dir: string; ref: string }
type Snapshot = { reader: RuleReader; refLabel: string; codeHint: string }

/** Never follow a replaced rules directory during cleanup. */
export function clearLinkedCode(out: string): void {
  const rules = join(out, 'rules')
  if (lstatSync(rules, { throwIfNoEntry: false })?.isDirectory())
    rmSync(join(rules, 'linked'), { recursive: true, force: true })
}

async function exportCode(dir: string, sha: string, dest: string): Promise<void> {
  mkdirSync(dest, { recursive: true })
  const archive = join(dest, '..', 'snapshot.tar')
  try {
    await git(['-C', dir, 'archive', '--format=tar', '--output', archive, sha])
    await tar(['-xf', archive, '--no-same-owner', '-C', dest])
    // A workspace grant must not expose the target of a tracked link outside the copy.
    for (const entry of readdirSync(dest, { recursive: true, withFileTypes: true })) {
      if (entry.isSymbolicLink()) unlinkSync(join(entry.parentPath, entry.name))
    }
  } finally {
    rmSync(archive, { force: true })
  }
}

/** Resolve the remote HEAD only for selected clones. Keep the rules and code on one commit. */
export async function stageClone(
  out: string,
  name: string,
  clone: Clone,
  warnings: string[],
): Promise<Snapshot> {
  const { dir } = clone
  let ref = clone.ref
  let stale = false
  try {
    const head = await git(['-C', dir, 'ls-remote', '--symref', 'origin', 'HEAD'])
    const branch = /^ref: refs\/heads\/(.+)\tHEAD$/mu.exec(head)?.[1]
    if (!branch) throw new Error('No default branch')
    ref = 'origin/' + branch
    await git([
      '-C',
      dir,
      'fetch',
      '--no-tags',
      '--no-prune',
      '--no-prune-tags',
      '--refmap=',
      '--no-recurse-submodules',
      '--no-write-fetch-head',
      'origin',
      `+refs/heads/${branch}:refs/remotes/${ref}`,
    ])
  } catch {
    stale = true
  }
  const code = 'linked/' + name + '/tree'
  const dest = resolve(out, 'rules', code)
  let sha: string
  try {
    // HEAD alone could be a developer's topic branch. Never present it as the default.
    if (!ref.startsWith('origin/')) throw new Error('No local default ref')
    sha = (await git(['-C', dir, 'rev-parse', '--verify', `refs/remotes/${ref}^{commit}`])).trim()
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
  const source = { reader: gitReader(dir, sha, git), refLabel: `default branch ${ref} at ${sha}` }
  try {
    await exportCode(dir, sha, dest)
    return { ...source, codeHint: JSON.stringify(code + '/') }
  } catch {
    rmSync(dest, { recursive: true, force: true })
    warnings.push(`${name}: could not export ${ref} at ${sha}. Linked code unavailable.`)
    return { ...source, codeHint: 'unavailable' }
  }
}
