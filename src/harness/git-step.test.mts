import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  symlinkSync,
  existsSync,
  mkdtempDisposableSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { expect, it, vi } from 'vitest'
import { request, after, fixture } from './codex-fake-io.mts'
import { gitStep } from './git-step.mts'
import { readArguments, runGitRead } from './git-read.mts'
import { harness as codex } from './codex.mts'
import { claudeArgs } from './claude-args.mts'
import { agyArgs, agyToolNote } from './agy-args.mts'

it.each([
  '',
  'diff',
  'diff HEAD',
  'grep',
  'grep bad\npattern',
  'blame',
  'blame ../escape',
  'rev-parse HEAD -- file',
  'show bad:path',
  'show HEAD:',
  'push',
  'commit',
  'alias',
  '-c alias.x=log x',
  '--exec-path=/tmp log',
  'show --output=file',
  'log --ext-diff',
  'diff --textconv',
  'diff --no-index',
  'log --format=%G?',
  'grep -f /etc/passwd',
  'show HEAD:../other',
  'blame -- /etc/passwd',
  'ls-files -- .git/config',
  'log HEAD -- -c',
  'log HEAD --output=file',
  'grep -O pattern',
  'grep --open-files-in-pager=sh pattern',
  'grep --no-index pattern',
  'grep -nf pattern',
  'grep -C x pattern',
  'grep -C 1234 pattern',
  'grep -C',
  'grep -e',
  'grep -n pattern HEAD -- :!../x',
  'grep -n pattern HEAD -- :(top)x',
  'ls-files -- :!.git/config',
  'blame HEAD -- :!x',
])('refuses %s', (command) => expect(() => readArguments(command.split(' '))).toThrow())

it.each([
  ['grep -n -i pattern', ['grep', '-n', '-i', '-e', 'pattern', 'HEAD']],
  ['grep -nE a|b HEAD -- src', ['grep', '-nE', '-e', 'a|b', 'HEAD', '--', ':(literal)src']],
  ['grep -e one -e two', ['grep', '-e', 'one', '-e', 'two', 'HEAD']],
  [
    'grep -A 3 -B2 -C3 -5 -w -P x',
    ['grep', '-A', '3', '-B2', '-C3', '-5', '-w', '-P', '-e', 'x', 'HEAD'],
  ],
  ['grep --line-number --no-color x', ['grep', '--line-number', '--no-color', '-e', 'x', 'HEAD']],
  [
    'grep -n x HEAD -- :!lock.yaml',
    ['grep', '-n', '-e', 'x', 'HEAD', '--', ':(exclude,literal)lock.yaml'],
  ],
  [
    'grep -n x HEAD -- :^a b',
    ['grep', '-n', '-e', 'x', 'HEAD', '--', ':(exclude,literal)a', ':(literal)b'],
  ],
  ['blame HEAD -- tracked', ['blame', '--no-textconv', 'HEAD', '--', 'tracked']],
])('maps %s', (command, argv) => expect(readArguments(command.split(' '))).toEqual(argv))

it('names the rejected grep option and what is allowed', () => {
  expect(() => readArguments(['grep', '-O', 'x'])).toThrow(/-O.*Allowed grep options.*-E.*-e/u)
  expect(() => readArguments(['log', '--ext-diff'])).toThrow(/--ext-diff.*Allowed: /u)
  expect(() => readArguments(['rev-parse', '--bad'])).toThrow(/Allowed: --verify/u)
  expect(() => readArguments(['cat-file', '-p', 'HEAD', '--', 'a'])).toThrow('Unexpected paths')
})

it('names the wrapper without a harness tool or a grant that differs by harness', () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'review-note-'))
  execFileSync('git', ['init', '-q', dir.path])
  using step = gitStep(request({ cwd: dir.path }))!
  expect(step.note).toContain('For Git reads use only')
  expect(step.note).not.toContain('outside the sandbox')
  expect(step.note).not.toContain('Read tool')
})

it('reads a pinned linked SHA-256 checkout with an origin through each adapter', async () => {
  using root = mkdtempDisposableSync(join(tmpdir(), 'review-checkout-'))
  const source = join(root.path, 'source')
  const cwd = join(root.path, 'linked')
  const run = (file: string, ...args: string[]) =>
    execFileSync(file, args, {
      cwd: root.path,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  const git = (...args: string[]) => run('git', '-C', source, ...args)
  run('git', 'init', '-q', '--object-format=sha256', source)
  git('remote', 'add', 'origin', 'https://example.invalid/test')
  writeFileSync(join(source, 'tracked'), 'sample\n')
  git('add', 'tracked')
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'initial',
  )
  git('worktree', 'add', '--detach', cwd, 'HEAD')
  const head = git('rev-parse', 'HEAD')
  git('update-ref', 'refs/remotes/origin/HEAD', head)
  const step = request({ cwd })
  using wrapper = gitStep(step)
  const file = wrapper!.executable
  const result = runGitRead(pathToFileURL(join(dirname(file), 'checkout')), [
    'cat-file',
    '-e',
    'HEAD',
  ])
  expect(result.status).toBe(0)
  const unsafe = join(root.path, 'unsafe path')
  mkdirSync(unsafe)
  vi.stubEnv('TMPDIR', unsafe)
  try {
    expect(() => gitStep(step)).toThrow('Unsafe Git launcher path')
  } finally {
    vi.unstubAllEnvs()
  }
  const alternates = join(source, '.git', 'objects/info/alternates')

  expect(run(file, 'show', 'HEAD:tracked')).toBe('sample')
  expect(
    run(file, 'log', '--follow', '--oneline', '--name-status', 'origin/HEAD', '--', 'tracked'),
  ).toContain('initial')
  expect(run(file, 'show', '-M', head, '--', 'tracked')).toContain('+sample')
  expect(() => run(file, 'commit', '--allow-empty')).toThrow('Unsupported Git command')
  expect(() => run(file, '-c', 'alias.x=log', 'x')).toThrow('Unsupported Git command')
  const claude = claudeArgs(step, wrapper)
  expect(after(claude, '--allowedTools').split(',')).toEqual(
    expect.arrayContaining([`Bash(${file}:*)`, `Bash(node ${file}:*)`]),
  )
  // `node` alone, or with an option first, could run any script.
  expect(after(claude, '--allowedTools')).not.toMatch(/Bash\(node(?::| -)/u)
  expect(after(claude, '--disallowedTools')).toContain('Bash(git:*)')
  expect(after(claude, '-p')).toContain('read files with the Read tool')
  expect(after(claude, '-p')).toContain(
    'every other program in the same Bash call needs permission',
  )
  expect(after(claude, '-p')).not.toContain('outside the sandbox')
  expect(after(agyArgs(step, wrapper), '-p')).toContain('allows that path as the command itself')
  expect(after(agyArgs(step, wrapper), '-p')).not.toContain('Read tool')
  expect(agyToolNote(['docs.example'], wrapper)).toContain('allows that path as the command itself')
  expect(JSON.parse(after(agyArgs(step, wrapper), '--settings')).permissions).toEqual({
    allow: [
      'read_url(invalid)',
      'command(' + file + ')',
      `read_file(${process.execPath})`,
      `read_file(${git('-C', cwd, 'rev-parse', '--absolute-git-dir')})`,
      `read_file(${join(realpathSync(source), '.git')})`,
    ],
    deny: ['command(git)'],
  })
  // A rule for a path agy could read as a pattern might grant more than the path.
  const patterns = ['/a*', '/a?', '/a[b]', '/a{b}', '/a(b)', '/a\\b']
  const odd = { ...wrapper!, reads: ['/plain', ...patterns] }
  const { allow } = JSON.parse(after(agyArgs(step, odd), '--settings')).permissions
  expect(allow.slice(2)).toEqual(['read_file(/plain)'])
  const login = join(root.path, 'login')
  mkdirSync(login)
  writeFileSync(join(login, 'auth.json'), '{}')
  vi.stubEnv('CODEX_HOME', login)
  try {
    vi.stubEnv('HOME', root.path)
    // Only the parent can see the operator's trust decision for a shared checkout.
    const config = join(root.path, 'operator.gitconfig')
    writeFileSync(config, '')
    vi.stubEnv('GIT_CONFIG_GLOBAL', config)
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    vi.stubEnv('GIT_TEST_ASSUME_DIFFERENT_OWNER', '1')
    expect(() => gitStep(step)).toThrow(/dubious ownership/u)
    writeFileSync(config, '[safe]\n\tdirectory = ' + realpathSync(cwd) + '\n')
    // A symlink loop makes the global config unreadable even for privileged runners.
    const blocked = join(root.path, '.gitconfig')
    symlinkSync(blocked, blocked)
    const env = { GIT_CONFIG_GLOBAL: blocked, GIT_CONFIG_NOSYSTEM: '0' }
    expect(() =>
      execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd,
        env: { ...process.env, ...env },
        stdio: 'pipe',
      }),
    ).toThrow(/gitconfig/u)
    let home = ''
    await codex.run({ ...step, env }, async (_command, args, options) => {
      expect(options?.env).toMatchObject({
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
      })
      home = options?.env?.CODEX_HOME ?? ''
      expect(readFileSync(join(home, 'auth.json'), 'utf8')).toBe('{}')
      expect(args).not.toContain('--ignore-rules')
      const instructions = args.find((arg) => arg.startsWith('developer_instructions='))
      expect(instructions).toContain('For Git reads use only')
      expect(instructions).toContain('only when every command in the call is that path')
      expect(instructions).toContain('No such file or directory')
      expect(instructions).not.toContain('Read tool')
      expect(instructions).toContain('One result holds 400000 bytes')
      expect(instructions).toContain('in separate calls')
      expect(instructions).toContain('parts of at most 200000 bytes')
      const policy = readFileSync(join(home, 'rules/review.rules'), 'utf8')
      const executable = policy.match(/pattern=\["([^"]+)"/u)?.[1] ?? ''
      expect(args.join(' ')).toContain(executable)
      expect(run(executable, 'rev-parse', 'HEAD')).toBe(head)
      writeFileSync(after(args, '-o'), '{"answer":4}')
      return fixture('codex-ok.jsonl')
    })
    expect(existsSync(home)).toBe(false)
    vi.stubEnv('CODEX_HOME', undefined)
    await codex.run(step, async (_command, args, options) => {
      expect(existsSync(join(options!.env!.CODEX_HOME!, 'auth.json'))).toBe(false)
      writeFileSync(after(args, '-o'), '{"answer":4}')
      return fixture('codex-ok.jsonl')
    })
  } finally {
    vi.unstubAllEnvs()
  }
  // Git ignores an empty or comment-only file, such as a sandbox placeholder.
  for (const ignored of ['', '\n# none\n']) {
    writeFileSync(alternates, ignored)
    using allowed = gitStep(step)
    expect(existsSync(allowed!.executable)).toBe(true)
  }
  writeFileSync(alternates, '# none\n' + root.path + '\n')
  expect(() => gitStep(step)).toThrow('self-contained')
  symlinkSync(join(source, '.git'), join(root.path, '.git'))
  expect(() => gitStep(request({ cwd: root.path }))).toThrow('symlinked Git metadata')
})

it.each([
  ['log --follow --oneline --name-status origin/HEAD -- tracked', 'origin/HEAD'],
  ['show -M abcd123 -- old new', '-M'],
  ['log -1 --format=%s HEAD -- tracked', '--no-ext-diff'],
  ['grep pattern', 'HEAD'],
  ['grep pattern HEAD', '-e'],
  ['blame tracked', 'HEAD'],
  ['blame HEAD -- tracked', '--no-textconv'],
  ['show HEAD:tracked', '--no-textconv'],
  ['diff HEAD~..HEAD', '--no-ext-diff'],
  ['diff HEAD~ HEAD', '--no-textconv'],
  ['diff --cached', '--cached'],
])('constrains %s', (command, expected) =>
  expect(readArguments(command.split(' '))).toContain(expected),
)
