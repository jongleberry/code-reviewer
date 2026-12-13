import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, join, resolve } from 'node:path'

import type { HarnessRun } from './types.mts'

// Git needs its repository format to interpret reftable refs and SHA-256 objects.
// Never grant an operator's shared config containing remotes, headers or other settings.
function formatConfig(common: string): string[] {
  const file = join(common, 'config')
  const config = readFileSync(file, 'utf8')
  if (!/^\s*(?:refstorage\s*=\s*reftable|objectformat\s*=\s*sha256)\s*$/imu.test(config)) return []
  const setting =
    /^(?:\[(?:core|extensions)\]|(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|relativeworktrees|refstorage|objectformat)\s*=\s*(?:0|1|true|false|reftable|sha256))?$/iu
  return config.split('\n').every((line) => setting.test(line.trim())) ? [file] : []
}

// A denied config gives Git EACCES. Mounting only these entries makes it absent
// instead, and also excludes hooks, credential files, logs and nested repositories.
function metadata(dir: string, common: string, shared: string): string[] {
  const entries = (root: string, names: string[]) =>
    names
      .map((name) => join(root, name))
      .filter((path) => {
        const stat = lstatSync(path, { throwIfNoEntry: false })
        return stat?.isFile() || stat?.isDirectory()
      })
  return [
    ...entries(dir, shared ? [basename(shared)] : []),
    ...entries(dir, ['HEAD', 'index', 'commondir', 'gitdir', 'refs', 'reftable']),
    ...entries(common, ['objects', 'refs', 'reftable', 'packed-refs', 'shallow', 'info/exclude']),
    ...formatConfig(common),
  ]
}

// Let Git resolve both relative and absolute metadata paths. External metadata
// must point back to this checkout before it can enter the shell's read profile.
function worktreeFiles(cwd: string, inputs: string[]): string[] {
  const file = join(cwd, '.git')
  if (!existsSync(file)) return [cwd]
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
  const shared = git('rev-parse', '--shared-index-path')
  for (const input of inputs) {
    const root = realpathSync(input)
    for (const path of [dir, common]) {
      if (path === root || path.startsWith(join(root, '/')) || root.startsWith(join(path, '/'))) {
        throw new Error('Codex input directory overlaps private Git metadata')
      }
    }
  }
  if (dir === common) {
    if (dir === join(realpathSync(cwd), '.git')) {
      // Grant the checkout's children individually so .git isn't implicitly included.
      const children = readdirSync(cwd, { withFileTypes: true })
      if (children.some((entry) => entry.isSymbolicLink())) {
        throw new Error('Codex requires a separate Git directory for top-level symlinks')
      }
      const files = children
        .filter((entry) => entry.name !== '.git')
        .map((entry) => join(cwd, entry.name))
      return [...files, ...metadata(dir, common, shared)]
    }
    // A separate Git directory or submodule stores its backlink in the module's own config.
    const worktree = git('config', '--local', '--get', 'core.worktree')
    if (resolve(dir, worktree) === realpathSync(cwd)) return [cwd, ...metadata(dir, common, shared)]
  } else {
    const backlink = join(dir, 'gitdir')
    if (
      lstatSync(backlink, { throwIfNoEntry: false })?.isFile() &&
      resolve(dir, readFileSync(backlink, 'utf8').trimEnd()) === realpathSync(file)
    ) {
      return [cwd, ...metadata(dir, common, shared)]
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
  const inputs = (request.addDirs ?? []).map((dir) => resolve(dir))
  const roots = new Set([
    ':minimal',
    ...inputs,
    ...worktreeFiles(cwd, inputs),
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
