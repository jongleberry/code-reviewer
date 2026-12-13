import { lstatSync, mkdirSync, readdirSync, rmSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { createCommandRunner } from '../../gh-cli/index.mts'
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

// Anchor directory filters so source modules such as src/edge_index/build survive.
const excludedDirectories = [
  'build',
  'dist',
  'target',
  'out',
  'coverage',
  'node_modules',
  'vendor',
  'third_party',
  'fixtures',
  '__fixtures__',
  'test-cases',
  'snapshots',
  '__snapshots__',
  'tests/common/snapshots',
]
const binaryPatterns = [
  '*.exe',
  '*.dll',
  '*.so',
  '*.dylib',
  '*.wasm',
  '*.bin',
  '*.jar',
  '*.zip',
  '*.gz',
  '*.png',
  '*.jpg',
  '*.pdf',
  '*.mp4',
]

const exclusions = [
  ...['', 'packages/*/', 'crates/*/', 'apps/*/'].flatMap((root) =>
    excludedDirectories.map((dir) => `:(exclude,glob,top)${root}${dir}/**`),
  ),
  ...binaryPatterns.map((pattern) => ':(exclude,glob,top)**/' + pattern),
]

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
  } catch (error) {
    rmSync(dest, { recursive: true, force: true })
    warnings.push(
      `${name}: could not export ${ref} at ${sha}: ${String(error)}. Linked code unavailable.`,
    )
    return { ...source, codeHint: 'unavailable' }
  }
}
