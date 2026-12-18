import {
  chmodSync,
  readFileSync,
  mkdirSync,
  symlinkSync,
  mkdtempSync,
  realpathSync,
  writeFileSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect, vi } from 'vitest'

import { READ_ONLY } from './types.mts'
import { defaultExec } from '../review/benchmark/exec.mts'
import { buildTree, treeGitDir } from '../review/benchmark/snapshot-tree.mts'
import { isolationProbe, readProfile, reviewProfile } from './codex-profile.mts'

it('grants activated mise installations and explicit run inputs', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'profile-')))
  try {
    const cwd = join(root, 'checkout')
    const tool = join(root, 'installs', 'tool')
    const install = join(tool, '1.2')
    const alias = join(tool, '1')
    const bin = join(install, 'bin')
    for (const path of [cwd, bin]) mkdirSync(path, { recursive: true })
    symlinkSync(install, alias)
    vi.stubEnv('PATH', [join(alias, 'bin'), tool].join(':'))
    vi.stubEnv('MISE_DATA_DIR', root)
    writeFileSync(join(bin, 'codex'), '')
    const profile = readProfile({ cwd, addDirs: [join(root, 'run"dir')] }).join(' ')
    for (const path of [cwd, install, alias, join(bin, 'codex'), join(root, 'run"dir')])
      expect(profile).toContain(JSON.stringify(path) + '="read"')
    expect(profile).not.toContain(JSON.stringify(tool))

    vi.stubEnv('PATH', undefined)
    expect(readProfile({ cwd }).join(' ')).not.toContain(bin)
  } finally {
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  }
})

it.each([
  ['ast-grep', 'cargo'],
  ['ast-grep', 'macOS'],
  ['ast-grep', 'checkout'],
  ['ast-grep', 'linked'],
  ['sg', 'cargo'],
  ['ast-grep', 'pnpm'],
  ['ast-grep', 'missing'],
  ['ast-grep', 'unknown'],
])('probes the requested %s tool from %s', async (name, layout) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'profile-scan-')))
  try {
    const cwd = join(root, 'checkout')
    const bin = join(root, 'bin')
    const file = join(bin, name)
    const install = join(root, 'global/v11', 'a'.repeat(64))
    const pkg = join(install, 'node_modules/@ast-grep/cli')
    const libc = join(root, 'store/v11/links/lib/node_modules/detect-libc')
    const nativeName = 'cli-' + process.platform + '-' + process.arch
    const native = join(root, 'store/v11/links/native/node_modules/@ast-grep', nativeName)
    mkdirSync(bin)
    mkdirSync(cwd)
    await defaultExec('git', ['-C', cwd, 'init', '-q'])
    if (layout === 'pnpm') {
      mkdirSync(pkg, { recursive: true })
      for (const dir of [libc, native]) mkdirSync(dir, { recursive: true })
      symlinkSync(libc, join(pkg, '../../detect-libc'))
      symlinkSync(native, join(pkg, '..', nativeName))
      writeFileSync(join(pkg, name), '')
      writeFileSync(file, '# cmd-shim-target=' + join(pkg, name), { mode: 0o755 })
    } else if (layout === 'checkout' || layout === 'linked') {
      writeFileSync(join(cwd, name), Buffer.from('7f454c46', 'hex'), { mode: 0o755 })
      if (layout === 'linked') symlinkSync(join(cwd, name), file)
    } else if (layout === 'macOS') {
      writeFileSync(file, Buffer.from('cffaedfe', 'hex'), { mode: 0o755 })
    } else if (layout !== 'missing') {
      writeFileSync(file, layout === 'cargo' ? Buffer.from('7f454c46', 'hex') : 'unknown', {
        mode: 0o755,
      })
    }
    const dependency = join(bin, 'ast-grep')
    if (name === 'sg') writeFileSync(dependency, Buffer.from('7f454c46', 'hex'), { mode: 0o755 })
    const view = {
      cwd,
      env: { PATH: layout === 'checkout' ? '.' : bin },
      can: { ...READ_ONLY, shell: [name + ' scan'] },
    }
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => {})
    const exec = vi.fn(async () => 'ast-grep 1')
    const { profile } = await reviewProfile(view, exec)
    if (['missing', 'unknown', 'checkout', 'linked'].includes(layout)) {
      expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(name))
      expect(exec).not.toHaveBeenCalled()
      expect(profile).toEqual(readProfile(view))
    } else {
      expect(warn).not.toHaveBeenCalled()
      expect(exec).toHaveBeenCalledTimes(name === 'sg' ? 2 : 1)
      if (name === 'sg') expect(profile.join(' ')).toContain(`"${dependency}"="read"`)
      expect(exec).toHaveBeenLastCalledWith(
        'codex',
        [...profile, 'sandbox', '--', file, '--version'],
        expect.anything(),
      )
      expect(profile.join(' ')).toContain(`"${file}"="read"`)
      expect(profile.join(' ')).not.toContain(`"${bin}"=`)
      for (const path of [pkg, libc, native])
        expect(profile.join(' ').includes(`"${path}"="read"`)).toBe(layout === 'pnpm')
    }
  } finally {
    vi.restoreAllMocks()
    rmSync(root, { recursive: true, force: true })
  }
})

it.each([
  'pnpm',
  'mise',
  'missing',
  'shared',
  'outside',
  'directory',
  'binary',
  'shadowed',
  'failed',
])('limits no-mistakes reads for %s', async (kind) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'profile-tools-')))
  try {
    const cwd = join(root, 'checkout')
    const home = join(root, 'pnpm')
    const mise = join(root, 'installs/no-mistakes/1')
    const bin = join(kind === 'mise' ? mise : home, 'bin')
    const shim = join(bin, 'no-mistakes')
    const real = join(bin, 'shim')
    const global = join(home, 'global/v11')
    const install = kind === 'shared' ? global : join(global, 'a'.repeat(64))
    const active = kind === 'pnpm' ? join(global, 'active') : install
    const modules = join(install, 'node_modules')
    const store = join(home, 'store/v11/links')
    const linked = join(kind === 'outside' ? root : store, 'js/node_modules')
    const pkg = join(linked, 'no-mistakes')
    const name = 'no-mistakes-' + process.platform + '-' + process.arch
    const native = join(store, 'binary/node_modules', name)
    const entry = join(pkg, 'bin/no-mistakes.js')
    for (const dir of [cwd, bin, join(active, 'node_modules'), join(pkg, 'bin'), native])
      mkdirSync(dir, { recursive: true })
    if (kind === 'pnpm') symlinkSync(active, install)
    symlinkSync(pkg, join(modules, 'no-mistakes'))
    symlinkSync(native, join(linked, name))
    symlinkSync(join(root, 'absent'), join(linked, name + '-missing'))
    symlinkSync(home, join(linked, name + '-outside'))
    writeFileSync(entry, '')
    if (kind === 'directory') mkdirSync(real)
    else if (kind === 'binary') writeFileSync(real, Buffer.alloc(65537))
    else if (kind !== 'missing')
      writeFileSync(
        real,
        kind === 'mise'
          ? ''
          : '# cmd-shim-target=' + join(modules, 'no-mistakes/bin/no-mistakes.js') + '\n',
      )
    if (kind !== 'missing') {
      chmodSync(real, 0o755)
      symlinkSync(real, shim)
    }
    const earlier = join(root, 'no-mistakes')
    if (kind === 'shadowed') writeFileSync(earlier, '', { mode: 0o644 })
    vi.stubEnv('MISE_DATA_DIR', root)
    await defaultExec('git', ['-C', cwd, 'init', '-q'])
    const view = { cwd, env: { PATH: [root, bin].join(':') } }
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => {})
    const exec = vi.fn(async (_command: string, _args: string[]) => {
      if (kind === 'failed') throw new Error('version failed')
      return 'no-mistakes 1'
    })
    const { profile } = await reviewProfile(view, exec)
    const granted = (path: string) => profile.join(' ').includes(JSON.stringify(path) + '="read"')
    const supported = kind === 'pnpm' || kind === 'shadowed'
    if (supported || kind === 'failed' || kind === 'mise') {
      expect(exec).toHaveBeenCalledExactlyOnceWith(
        'codex',
        expect.arrayContaining(['sandbox', '--', shim, '--version']),
        expect.objectContaining({ env: view.env }),
      )
      expect(exec.mock.calls[0]?.[1].slice(-2)).toEqual([shim, '--version'])
    } else expect(exec).not.toHaveBeenCalled()
    if (!supported) expect(profile).toEqual(readProfile(view))
    expect(warn).toHaveBeenCalledTimes(supported || kind === 'mise' ? 0 : 1)
    expect(granted(mise)).toBe(kind === 'mise')
    for (const path of [shim, real, install, entry, pkg, native])
      expect(granted(path)).toBe(supported)
    for (const path of [earlier, home, bin, global, store]) expect(granted(path)).toBe(false)
    await using probe = await isolationProbe(profile, 'schema')
    const check = probe.args.at(-3)
    expect(check).not.toContain('git rev-parse')
    expect(check).not.toContain('no-mistakes')
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  }
})

const layouts = [
  'clone',
  'separate',
  'linked',
  'bare',
  'relative',
  'sha256',
  'submodule',
  ...(process.env.CHECK_CODEX_GIT === '1' ? ['reftable'] : []),
]

it.each(layouts)(
  'discovers Git metadata, validates backlinks and hides metadata for a real %s checkout',
  async (kind) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'profile-git-')))
    try {
      const source = join(root, 'source')
      const git = async (dir: string, ...args: string[]) =>
        (await defaultExec('git', ['-C', dir, ...args])).trim()
      await git(
        root,
        'init',
        '-q',
        ...(kind === 'sha256' ? ['--object-format=sha256'] : []),
        ...(kind === 'reftable' ? ['--ref-format=reftable'] : []),
        source,
      )
      writeFileSync(join(source, 'tracked'), 'before\n')
      if (kind === 'separate') {
        symlinkSync('tracked', join(source, 'alias'))
        symlinkSync('../private', join(source, 'outside'))
      }
      await git(source, 'add', '.')
      await git(
        source,
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.test',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-q',
        '--allow-empty',
        '-m',
        'initial',
      )
      const parent = join(root, 'parent')
      const cwd = kind === 'submodule' ? join(parent, 'module') : join(root, 'checkout')

      if (kind === 'clone') {
        await git(root, 'clone', '-q', source, cwd)
      } else if (kind === 'separate') {
        await git(root, 'clone', '--separate-git-dir=' + parent, source, cwd)
        await git(cwd, 'config', 'core.worktree', cwd)
      } else if (kind === 'submodule') {
        await git(root, 'init', '-q', parent)
        await git(
          parent,
          '-c',
          'protocol.file.allow=always',
          'submodule',
          'add',
          '-q',
          source,
          'module',
        )
      } else {
        if (kind === 'bare') await git(root, 'clone', '--bare', source, parent)
        await git(
          kind === 'bare' ? parent : source,
          '-c',
          'worktree.useRelativePaths=' + String(kind === 'relative'),
          'worktree',
          'add',
          '--detach',
          cwd,
          'HEAD',
        )
      }
      const dir = await git(cwd, 'rev-parse', '--absolute-git-dir')
      const common = await git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir')
      writeFileSync(join(cwd, 'tracked'), 'after\n')
      const run = join(root, 'run')
      mkdirSync(run)
      const profile = readProfile({ cwd, addDirs: [run] })
      for (const input of ['/', root, dir, join(common, 'objects')]) {
        expect(() => readProfile({ cwd, addDirs: [input] })).toThrow(
          'overlaps private Git metadata',
        )
      }
      // Granting only the children breaks getcwd on macOS for standalone clones.
      expect(profile.join(' ')).toContain(JSON.stringify(cwd) + '="read"')
      // Only a checkout that holds its own metadata needs a deny entry; it would block the Git launcher.
      if (kind === 'clone')
        expect(profile.join(' ')).toContain(JSON.stringify(join(cwd, '.git')) + '="none"')
      else expect(profile.join(' ')).not.toContain('="none"')
      expect(profile.join(' ')).not.toContain(JSON.stringify(dir) + '="read"')
      expect(profile.join(' ')).not.toContain(JSON.stringify(join(dir, 'HEAD')) + '="read"')
      const sibling = join(common, 'worktrees', 'other', 'index')
      if (dir !== common) {
        await git(cwd, 'worktree', 'add', '--detach', join(root, 'other'), 'HEAD')
        expect(readFileSync(sibling).length).toBeGreaterThan(0)
        expect(profile.join(' ')).not.toContain(JSON.stringify(common))
        for (const name of ['objects', 'refs'])
          expect(profile.join(' ')).not.toContain(JSON.stringify(join(common, name)) + '="read"')
      }
      await using probe = await isolationProbe(profile, join(root, 'private'))
      const { args } = probe
      expect(args.at(-3)).not.toContain('git rev-parse')
      if (process.env.CHECK_CODEX_GIT === '1') {
        if (kind === 'relative')
          expect(readFileSync(join(dir, 'gitdir'), 'utf8')).toMatch(/^\.\.\//u)
        writeFileSync(join(root, 'private'), 'outside')
        expect(await defaultExec('codex', args, { cwd })).toBe('')
        if (dir !== common) {
          const read = [...profile, 'sandbox', '--', '/bin/cat', sibling]
          await expect(defaultExec('codex', read, { cwd })).rejects.toThrow()
        }
      }
      const token = 'synthetic-config-marker'
      await git(cwd, 'config', 'http.https://example.test/.extraHeader', 'Authorization: ' + token)
      await git(cwd, 'config', 'remote.fixture.url', 'https://user:' + token + '@example.test/repo')
      const privateFiles = []
      for (const root of new Set([dir, common])) {
        mkdirSync(join(root, 'hooks'), { recursive: true })
        for (const name of ['config.worktree', 'credentials', 'hooks/pre-commit']) {
          const file = join(root, name)
          writeFileSync(file, '# ' + token)
          privateFiles.push(file)
        }
      }
      privateFiles.push(join(common, 'config'))
      const restricted = readProfile({ cwd, addDirs: [run] })
      for (const file of privateFiles) {
        expect(readFileSync(file, 'utf8')).toContain(token)
        expect(restricted.join(' ')).not.toContain(JSON.stringify(file))
      }
      if (process.env.CHECK_CODEX_GIT === '1') {
        const sandbox = (...args: string[]) =>
          defaultExec('codex', [...restricted, 'sandbox', '--', ...args], { cwd })
        await sandbox(
          'sh',
          '-c',
          'for file do if test -r "$file"; then exit 1; fi; done',
          'check',
          ...privateFiles,
        )
        if (kind === 'clone') {
          expect(await sandbox('/bin/pwd')).toBe(cwd + '\n')
          expect(await sandbox('cat', 'tracked')).toBe('after\n')
        }
        if (kind === 'separate') {
          expect(await sandbox('cat', 'alias')).toBe('after\n')
          await expect(sandbox('cat', 'outside')).rejects.toThrow()
        }
      }
      if (kind === 'clone') {
        symlinkSync('tracked', join(cwd, 'alias'))
        symlinkSync('.git/config', join(cwd, 'private-config'))
        expect(readProfile({ cwd }).join(' ')).toContain(
          JSON.stringify(join(cwd, '.git')) + '="none"',
        )
        if (process.env.CHECK_CODEX_GIT === '1')
          await expect(
            defaultExec('codex', [...restricted, 'sandbox', '--', 'cat', 'private-config'], {
              cwd,
            }),
          ).rejects.toThrow()
        return
      }
      if (kind === 'submodule' || kind === 'separate')
        await git(cwd, 'config', 'core.worktree', source)
      else writeFileSync(join(dir, 'gitdir'), join(source, '.git'))
      expect(() => readProfile({ cwd })).toThrow('does not point back')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

it('hides a separate Git directory that sits inside the checkout', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'profile-inner-')))
  try {
    const git = (dir: string, ...args: string[]) => defaultExec('git', ['-C', dir, ...args])
    const source = join(root, 'source')
    await git(root, 'init', '-q', source)
    await git(
      source,
      '-c',
      'user.name=F',
      '-c',
      'user.email=f@example.test',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'initial',
    )
    const cwd = join(root, 'checkout')
    await git(root, 'clone', '-q', '--separate-git-dir=' + join(cwd, 'meta'), source, cwd)
    await git(cwd, 'config', 'core.worktree', cwd)
    const profile = readProfile({ cwd }).join(' ')
    expect(profile).toContain(JSON.stringify(join(cwd, 'meta')) + '="none"')
    expect(profile).not.toContain(JSON.stringify(join(cwd, '.git')) + '="none"')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it.skipIf(process.platform === 'win32')(
  'fails the network probe on a reachable or missing Unix socket',
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'ipc-'))
    try {
      const { profile } = await reviewProfile({ cwd: root }, defaultExec, [], [], true)
      await using probe = await isolationProbe(profile, join(root, 'schema'))
      const args = probe.args.slice(probe.args.indexOf('/bin/sh') + 1)
      // Run the real check outside Codex in a read-only directory.
      const run = () => defaultExec('/bin/sh', args, { cwd: '/usr/bin', timeoutMs: 5000 })
      await expect(run()).rejects.toMatchObject({ code: 2 })
      args[args.length - 1] = join(root, 'missing')
      await expect(run()).rejects.toMatchObject({ code: 1 })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

it('adds no deny entry for a benchmark snapshot, whose Git directory sits beside the checkout', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'profile-snapshot-')))
  try {
    const git = async (dir: string, ...args: string[]) =>
      (await defaultExec('git', ['-C', dir, ...args])).trim()
    const source = join(root, 'source')
    await git(root, 'init', '-q', source)
    await git(
      source,
      '-c',
      'user.name=F',
      '-c',
      'user.email=f@example.test',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'initial',
    )
    const head = await git(source, 'rev-parse', 'HEAD')
    const cache = join(root, 'cache.git')
    await git(root, 'init', '-q', '--bare', cache)
    await git(cache, 'fetch', '-q', source, head)
    const cwd = join(root, 'case', 'tree')
    await buildTree(cwd, cache, { baseBranch: 'main', baseSha: head, headSha: head }, defaultExec)
    const profile = readProfile({ cwd }).join(' ')
    expect(profile).toContain(JSON.stringify(cwd) + '="read"')
    expect(profile).not.toContain('="none"')
    expect(profile).not.toContain(JSON.stringify(treeGitDir(cwd)))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
