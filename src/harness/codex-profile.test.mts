import { mkdirSync, symlinkSync, mkdtempSync, realpathSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect, vi } from 'vitest'

import { defaultExec } from '../review/benchmark/exec.mts'
import { readProfile } from './codex-profile.mts'

it('grants a linked checkout its own index and Git objects only with a matching backlink', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'profile-')))
  try {
    const common = join(root, 'repo', '.git')
    const cwd = join(root, 'checkout')
    const dir = join(common, 'worktrees', 'one')
    const file = join(cwd, '.git')
    const objects = join(common, 'objects')
    const tool = join(root, 'installs', 'tool')
    const install = join(tool, '1.2')
    const alias = join(tool, '1')
    const bin = join(install, 'bin')
    for (const path of [cwd, dir, objects, bin]) mkdirSync(path, { recursive: true })
    symlinkSync(install, alias)
    vi.stubEnv('PATH', [join(alias, 'bin'), tool].join(':'))
    vi.stubEnv('MISE_DATA_DIR', root)
    writeFileSync(file, 'gitdir: /not-a-worktree')
    expect(readProfile({ cwd }).join(' ')).not.toContain(common)
    writeFileSync(file, 'gitdir: ' + dir)
    expect(readProfile({ cwd }).join(' ')).not.toContain(common)
    writeFileSync(join(dir, 'gitdir'), 'other')
    expect(readProfile({ cwd }).join(' ')).not.toContain(common)
    writeFileSync(join(dir, 'gitdir'), file)
    writeFileSync(join(bin, 'codex'), '')
    const profile = readProfile({ cwd, addDirs: [join(root, 'run"dir')] }).join(' ')
    for (const path of [
      cwd,
      dir,
      objects,
      install,
      alias,
      join(bin, 'codex'),
      join(root, 'run"dir'),
    ])
      expect(profile).toContain(JSON.stringify(path) + '="read"')
    expect(profile).not.toContain(JSON.stringify(tool))
    expect(profile).not.toContain(JSON.stringify(common))
    vi.stubEnv('PATH', undefined)
    expect(readProfile({ cwd }).join(' ')).not.toContain(bin)
  } finally {
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  }
})

it('grants a real linked checkout its Git metadata when the common repository is bare', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'bare-profile-')))
  try {
    const common = join(root, 'project.git')
    const cwd = join(root, 'checkout')
    const git = (...args: string[]) => defaultExec('git', ['-C', common, ...args])
    await defaultExec('git', ['init', '--quiet', '--bare', common])
    const tree = (await git('mktree')).trim()
    const head = (
      await git(
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.test',
        'commit-tree',
        tree,
        '-m',
        'initial',
      )
    ).trim()
    await git('worktree', 'add', '--detach', cwd, head)
    const dir = (await defaultExec('git', ['-C', cwd, 'rev-parse', '--absolute-git-dir'])).trim()
    const profile = readProfile({ cwd }).join(' ')
    for (const path of [dir, join(common, 'objects'), join(common, 'refs')])
      expect(profile).toContain(JSON.stringify(path) + '="read"')
    expect(profile).not.toContain(JSON.stringify(common))
    writeFileSync(join(dir, 'gitdir'), join(root, 'other', '.git'))
    expect(readProfile({ cwd }).join(' ')).not.toContain(common)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
