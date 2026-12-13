import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import type { HarnessRun } from './types.mts'

/** A detached checkout needs its own index and the shared object store, not the parent clone. */
function worktreeFiles(cwd: string): string[] {
  const file = join(cwd, '.git')
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) return []
  const match = /^gitdir: (\/.+)\/worktrees\/([^/]+)$/u.exec(readFileSync(file, 'utf8').trim())
  if (!match) return []
  const common = match[1] as string
  const dir = join(common, 'worktrees', match[2] as string)
  const backlink = join(dir, 'gitdir')
  if (!lstatSync(backlink, { throwIfNoEntry: false })?.isFile()) return []
  if (readFileSync(backlink, 'utf8').trim() !== realpathSync(file)) return []
  return [
    dir,
    ...['objects', 'refs', 'packed-refs', 'shallow']
      .map((name) => join(common, name))
      .filter(existsSync),
  ]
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
