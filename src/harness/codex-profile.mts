import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import type { HarnessRun } from './types.mts'

// Let Git resolve both relative and absolute metadata paths. External metadata
// must point back to this checkout before it can enter the shell's read profile.
function worktreeFiles(cwd: string): string[] {
  const file = join(cwd, '.git')
  if (!existsSync(file)) return []
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trimEnd()
  const [dir, common] = git(
    'rev-parse',
    '--path-format=absolute',
    '--absolute-git-dir',
    '--git-common-dir',
  ).split('\n') as [string, string]
  if (dir === common) {
    if (dir === join(realpathSync(cwd), '.git')) return [dir]
    // A submodule stores its backlink in the module's own config.
    const worktree = git('config', '--local', '--get', 'core.worktree')
    if (resolve(dir, worktree) === realpathSync(cwd)) return [dir]
  } else {
    const backlink = join(dir, 'gitdir')
    if (
      lstatSync(backlink, { throwIfNoEntry: false })?.isFile() &&
      resolve(dir, readFileSync(backlink, 'utf8').trimEnd()) === realpathSync(file)
    ) {
      // The common directory also contains sibling indexes and submodule repositories.
      return [
        dir,
        ...['config', 'objects', 'refs', 'reftable', 'packed-refs', 'shallow']
          .map((name) => join(common, name))
          .filter(existsSync),
      ]
    }
  }
  throw new Error('Git metadata does not point back to this checkout')
}

export function probeArgs(profile: string[], cwd: string, schema: string): string[] {
  const check = 'test -r . && ! test -w . && ! test -r "$1"'
  // Fixture snapshots and isolated no-tools steps have no repository.
  const verify = existsSync(join(cwd, '.git'))
    ? ' && git rev-parse HEAD && git cat-file -e HEAD'
    : ''
  return [...profile, 'sandbox', '--', '/bin/sh', '-c', check + verify, 'probe', schema]
}

/** Codex translates the same named profile to bubblewrap on Linux and Seatbelt on macOS. */
export function readProfile(request: Pick<HarnessRun, 'cwd' | 'addDirs'>): string[] {
  const cwd = resolve(request.cwd ?? process.cwd())
  const path = (process.env.PATH ?? '').split(delimiter)
  const codex = path.map((dir) => join(dir, 'codex')).find(existsSync)
  const installs = join(
    process.env.MISE_DATA_DIR ?? join(homedir(), '.local/share/mise'),
    'installs',
  )
  const roots = new Set([
    ':minimal',
    cwd,
    ...(request.addDirs ?? []).map((dir) => resolve(dir)),
    ...worktreeFiles(cwd),
    process.execPath,
    ...(codex ? [realpathSync(codex)] : []),
    ...path.flatMap((dir) => {
      const active = resolve(dir)
      if (!active.startsWith(installs + '/') || !existsSync(active)) return []
      const [tool, version] = active.slice(installs.length + 1).split('/')
      if (!tool || !version) return []
      const root = join(installs, tool, version)
      return [root, realpathSync(root)]
    }),
  ])
  const entries = [...roots].map((root) => JSON.stringify(root) + '="read"')
  return [
    '-c',
    'default_permissions="reviewer"',
    '-c',
    `permissions.reviewer.filesystem={${entries.join(',')}}`,
    '-c',
    'permissions.reviewer.network.enabled=false',
    '-c',
    'approval_policy="never"',
  ]
}
