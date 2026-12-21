import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { grepOption } from './git-grep.mts'

// This file also runs as a standalone executable in a private step directory.
// Git can abort on EPERM or EACCES when reading host config. Keep repository
// config available to the wrapper for checkout formats such as SHA-256.
export const gitConfigEnv = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }

const patch = ['--stat', '--name-only', '--name-status', '--oneline', '-p', '-U0', '--no-patch']
const flags = new Map([
  ['log', [...patch, '--follow', '--all', '--format=%s', '--format=%H', '--format=%h %s']],
  ['show', [...patch, '-M']],
  ['diff', ['--stat', '--name-only', '--name-status', '-U0', '--cached']],
  ['ls-tree', ['-r', '--name-only', '-l']],
  ['ls-files', ['--stage', '-s']],
  ['rev-parse', ['--verify', '--short']],
  ['merge-base', ['--is-ancestor', '--all']],
  ['blame', ['-w', '--porcelain', '--line-porcelain']],
  ['grep', []],
  ['cat-file', ['-t', '-p', '-s', '-e']],
])
export const gitReads = [...flags.keys()]

const excludePrefix = /^:[!^]/u

function pathAllowed(path: string): boolean {
  return (
    /^[a-zA-Z0-9_.@ +/-]+$/u.test(path) &&
    !path.startsWith('-') &&
    path
      .split('/')
      .every(
        (part) => part !== '' && part !== '.' && part !== '..' && part.toLowerCase() !== '.git',
      )
  )
}

const revision = /^(?:HEAD|origin\/HEAD|[0-9a-f]{4,64})(?:[~^][0-9]*)*$/u

/** Construct argv from a closed grammar. Never forward arbitrary options or pathspecs. */
export function readArguments([command = '', ...args]: string[]): string[] {
  const allowed = flags.get(command)
  if (!allowed) throw new Error('Unsupported Git command')
  const options: string[] = []
  while (args[0]?.startsWith('-') && args[0] !== '--') {
    const option = args.shift()!
    if (command === 'grep') {
      options.push(...grepOption(option, args))
      continue
    }
    if (!allowed.includes(option) && !(command === 'log' && /^-[1-9]\d{0,4}$/u.test(option)))
      throw new Error('Unsupported Git option ' + option + '. Allowed: ' + allowed.join(' '))
    options.push(option)
  }
  const separator = args.indexOf('--')
  const paths = separator < 0 ? [] : args.splice(separator).slice(1)
  const pathspecs = ['log', 'show', 'diff', 'ls-files', 'grep'].includes(command)
  const excluded = (path: string) => pathspecs && excludePrefix.test(path)
  if (!paths.every((path) => pathAllowed(excluded(path) ? path.slice(2) : path)))
    throw new Error(
      'Invalid checkout path. Use plain relative paths, or ":!path" to exclude one, after --',
    )
  const result = [command]
  if (['show', 'log', 'diff'].includes(command))
    result.push('--no-ext-diff', '--no-textconv', '--ignore-submodules=all')
  if (command === 'blame') result.push('--no-textconv')
  if (command !== 'grep') result.push(...options)
  if (command === 'grep') {
    if (!options.includes('-e')) {
      const pattern = args.shift()
      if (!pattern || pattern.startsWith('-') || /[\r\n]/u.test(pattern))
        throw new Error('Expected grep pattern')
      options.push('-e', pattern)
    }
    result.push(...options)
    if (!args.length) args.push('HEAD')
  }
  if (command === 'blame') {
    if (!paths.length && args.length) paths.push(args.pop()!)
    if (paths.length !== 1 || !pathAllowed(paths[0]!)) throw new Error('Expected blame path')
    if (!args.length) args.push('HEAD')
  }
  for (const arg of args) {
    if (revision.test(arg)) continue
    const [ref = '', path, ...rest] = arg.split(':')
    if (
      ['show', 'cat-file'].includes(command) &&
      revision.test(ref) &&
      path &&
      !rest.length &&
      pathAllowed(path)
    )
      continue
    if (
      ['diff', 'log'].includes(command) &&
      arg.split(/\.{2,3}/u).every((value) => revision.test(value))
    )
      continue
    throw new Error('Expected HEAD, origin/HEAD or object ID')
  }
  if (
    command === 'diff' &&
    !options.includes('--cached') &&
    args.length < 2 &&
    !args[0]?.includes('..')
  )
    throw new Error('Expected two revisions')
  if (
    paths.length &&
    !['log', 'show', 'diff', 'ls-tree', 'ls-files', 'blame', 'grep'].includes(command)
  )
    throw new Error('Unexpected paths')
  const specs = paths.map((path) =>
    !pathspecs ? path : excluded(path) ? ':(exclude,literal)' + path.slice(2) : ':(literal)' + path,
  )
  return [...result, ...args, ...(specs.length ? ['--', ...specs] : [])]
}

export function runGitRead(checkout: URL, argv: string[]) {
  const { cwd, gitDir, home } = JSON.parse(readFileSync(checkout, 'utf8')) as {
    cwd: string
    gitDir: string
    home: string
  }
  const args = readArguments(argv)
  const result = spawnSync(
    'git',
    [
      '--no-pager',
      '--no-optional-locks',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'core.hooksPath=/dev/null',
      ...args,
    ],
    {
      cwd,
      stdio: ['ignore', 'inherit', 'inherit'],
      env: {
        PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
        HOME: home,
        ...gitConfigEnv,
        GIT_DIR: gitDir,
        GIT_WORK_TREE: cwd,
        GIT_NO_LAZY_FETCH: '1',
        GIT_ALLOW_PROTOCOL: '',
      },
    },
  )
  return result
}
