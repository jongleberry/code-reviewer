import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect, vi } from 'vitest'

import { readProfile } from './codex-profile.mts'

it('grants a linked checkout its own index and Git objects only with a matching backlink', () => {
  const root = mkdtempSync(join(tmpdir(), 'profile-'))
  try {
    const common = join(root, 'repo', '.git')
    const cwd = join(root, 'checkout')
    const dir = join(common, 'worktrees', 'one')
    const file = join(cwd, '.git')
    const objects = join(common, 'objects')
    const bin = join(root, 'installs', 'tool', 'bin')
    for (const path of [cwd, dir, objects, bin]) mkdirSync(path, { recursive: true })
    vi.stubEnv('PATH', bin)
    vi.stubEnv('MISE_DATA_DIR', root)
    writeFileSync(file, 'gitdir: /not-a-worktree')
    expect(readProfile({ cwd }).join(' ')).not.toContain(common)
    writeFileSync(file, 'gitdir: ' + dir)
    writeFileSync(join(dir, 'gitdir'), 'other')
    expect(readProfile({ cwd }).join(' ')).not.toContain(common)
    writeFileSync(join(dir, 'gitdir'), file)
    writeFileSync(join(bin, 'codex'), '')
    const profile = readProfile({ cwd, addDirs: [join(root, 'run"dir')] }).join(' ')
    for (const path of [cwd, dir, objects, bin, join(bin, 'codex'), join(root, 'run"dir')])
      expect(profile).toContain(JSON.stringify(path) + '="read"')
    expect(profile).not.toContain(JSON.stringify(common))
    vi.stubEnv('PATH', undefined)
    expect(readProfile({ cwd }).join(' ')).not.toContain(bin)
  } finally {
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  }
})
