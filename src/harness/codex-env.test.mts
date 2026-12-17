import {
  readFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import os, { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, vi } from 'vitest'

import type { Exec } from '../review/benchmark/exec.mts'
import { harness } from './codex.mts'
import { after, fakeExec, fixture, request } from './codex-fake-io.mts'
import { NO_TOOLS, READ_ONLY } from './types.mts'

it.each([READ_ONLY, NO_TOOLS])(
  'gives ripgrep a readable step config (files=$files)',
  async (can) => {
    await harness.run(
      request({ can, cwd: '/snap', env: { RIPGREP_CONFIG_PATH: '/operator/rg' } }),
      async (command, args, options) => {
        const config = options?.env?.RIPGREP_CONFIG_PATH ?? ''
        const root = can.files ? options?.env?.MISE_STATE_DIR : options?.cwd
        expect(config).toBe(`${root}/ripgreprc`)
        const profile = args.find((arg) => arg.startsWith('permissions.reviewer.filesystem='))
        expect(profile).toContain(JSON.stringify(root) + (can.files ? '="write"' : '="read"'))
        expect(readFileSync(config, 'utf8')).toBe('--no-ignore-exclude\n')
        return fakeExec('{}')(command, args, options)
      },
    )
  },
)

it('uses the system path when PATH is unset on Linux', async () => {
  using _platform = vi.spyOn(os, 'platform').mockReturnValue('linux')
  vi.stubEnv('PATH', undefined)
  try {
    const exec = fakeExec('{"answer":4}')
    await harness.run(request({ env: {}, cwd: '/snap' }), exec)
    expect(exec.mock.calls[0]?.[2]).toMatchObject({
      env: { CODE_REVIEWER_ORIGINAL_PATH: '/usr/bin:/bin' },
    })
  } finally {
    vi.unstubAllEnvs()
  }
})

it('keeps the caller environment on other platforms', async () => {
  using _platform = vi.spyOn(os, 'platform').mockReturnValue('darwin')
  const exec = fakeExec('{"answer":4}')
  await harness.run(request({ env: { PATH: '/tools' } }), exec)
  expect(exec.mock.calls[0]?.[2]?.env).toMatchObject({ PATH: '/tools' })
  expect(exec.mock.calls[0]?.[2]?.env).not.toHaveProperty('CODE_REVIEWER_CACHE_HOME')
})

it('bounds Linux queries outside no-mistakes and scopes the cache to the step', async () => {
  using _platform = vi.spyOn(os, 'platform').mockReturnValue('linux')
  const tools = mkdtempSync(join(tmpdir(), 'importer-tools-'))
  try {
    writeFileSync(
      join(tools, 'no-mistakes'),
      '#!/bin/sh\necho "$XDG_CACHE_HOME|$NO_MISTAKES_LOCK_DIR|$*"\n',
      {
        mode: 0o700,
      },
    )
    writeFileSync(
      join(tools, 'timeout'),
      '#!/bin/sh\nprintf "%s|%s|" "$1" "$2"\nshift\nexec "$@"\n',
      {
        mode: 0o700,
      },
    )
    const path = `${tools}:/usr/bin:/bin`
    await harness.run(request({ cwd: '/snap', env: { PATH: path } }), async (_, args, options) => {
      const dir = dirname(after(args, '-o'))
      expect(options?.env).toMatchObject({
        PATH: `${dir}:${path}`,
        CODE_REVIEWER_CACHE_HOME: join(dir, 'cache'),
      })
      const profile = args.find((arg) => arg.startsWith('permissions.reviewer.filesystem='))
      expect(options?.checkArgs).toContain(profile)
      expect(profile).toContain(`"${dir}/cache"="write"`)
      expect(profile).toContain(`"${dir}/no-mistakes"="read"`)
      expect(profile).not.toContain(`"${dir}"=`)
      const run = (...argv: string[]) =>
        execFileSync('no-mistakes', argv, { env: options?.env, encoding: 'utf8' }).trim()
      const cases = [
        ['importers a.ts', '30s', 'importers a.ts'],
        ['dependents a.ts --root . --format json', '30s', 'dependents a.ts --root . --format json'],
        ['--jobs 2 importers -- --timeout', '30s', '--jobs 2 importers -- --timeout'],
        ['importers a.ts --timeout=5', '5s', 'importers a.ts'],
        ['--timeout 0 impacted-checks', '0s', 'impacted-checks'],
        ['--profile ci call-sites', '0s', '--lock-timeout 0 call-sites'],
        [
          'exports-of --profile=ci --timeout 4 --lock-timeout 2 --invocation-timeout-ms 5',
          '0s',
          '--lock-timeout 0 exports-of',
        ],
        ['dead-exports --invocation-timeout-ms 1250', '1.250s', 'dead-exports'],
        ['--invocation-timeout-ms=7 dependents a.ts', '0.007s', 'dependents a.ts'],
        ['dependents --invocation-timeout-ms 60000', '30s', 'dependents'],
        ['--timeout 0 dependents --invocation-timeout-ms 60000', '60.000s', 'dependents'],
        ['--timeout 1 dependents --invocation-timeout-ms=1500', '1s', 'dependents'],
        ['--timeout 2 dependents --invocation-timeout-ms=1500', '1.500s', 'dependents'],
        ['dependents --lock-timeout=2', '30s', '--lock-timeout 2 dependents'],
        ['help', '30s', 'help'],
        ['--version', '30s', '--version'],
      ] as const
      for (const [input, duration, forwarded] of cases) {
        expect(run(...input.split(' ')), input).toBe(
          `${duration}|no-mistakes|${dir}/cache|${dir}/cache/no-mistakes|--timeout 0 ${forwarded}`,
        )
      }
      writeFileSync(after(args, '-o'), '{"answer":4}')
      return fixture('codex-ok.jsonl')
    })
  } finally {
    rmSync(tools, { recursive: true, force: true })
  }
})

// The pnpm shim has a native sibling. A wrapper that picks that sibling directly
// would skip the package's dispatch, even for package-only commands.
const nativeCommands = [
  'postgres',
  'dependencies',
  'dependents',
  'related',
  'symbols',
  'import-usages',
  'exports-of',
  'dead-exports',
  'call-sites',
  'resolve-check',
  'fetches',
  'flow',
  'playwright',
  'react',
  'queues',
  'server',
  'infra',
  'swift',
  'check',
  'config',
  'tests',
  'lock',
  'changes',
  'lockfile',
  'ci',
  'impacted-checks',
  'data-pw',
  'effects',
  'rsc-callers',
  'registry-extension',
  'help',
]

it.each([
  ...nativeCommands.map((name) => [name, 'native']),
  ['planning-impact', 'package'],
  ['importers', 'native'],
])('runs %s through the installed pnpm launcher (%s)', async (command, provider) => {
  using _platform = vi.spyOn(os, 'platform').mockReturnValue('linux')
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'codex-pnpm-')))
  try {
    const bin = join(home, 'bin')
    const shim = join(bin, 'no-mistakes')
    const modules = join(home, 'global/v11', 'a'.repeat(64), 'node_modules')
    const entry = join(modules, 'no-mistakes/bin/no-mistakes.js')
    const native = join(modules, `no-mistakes-linux-${process.arch}-gnu/bin/no-mistakes`)
    for (const path of [bin, dirname(entry), dirname(native)]) mkdirSync(path, { recursive: true })
    writeFileSync(entry, '')
    writeFileSync(native, '#!/bin/sh\necho "native $*"\n', { mode: 0o700 })
    writeFileSync(
      shim,
      `#!/bin/sh
if [ "$3" = planning-impact ]; then echo "package $*"; else exec "${native}" "$@"; fi
# cmd-shim-target=${entry}
`,
      { mode: 0o700 },
    )
    writeFileSync(join(bin, 'timeout'), '#!/bin/sh\nprintf "bounded "\nshift\nexec "$@"\n', {
      mode: 0o700,
    })
    const path = `${entry}:${bin}:/usr/bin:/bin`
    await harness.run(request({ env: { PATH: path } }), async (_, args, options) => {
      if (args.includes('sandbox')) return 'no-mistakes 1'
      expect(options?.env?.CODE_REVIEWER_LAUNCHER).toBe(shim)
      const output = execFileSync('no-mistakes', [command, '--help'], {
        env: options?.env,
        encoding: 'utf8',
      })
      expect(output.trim()).toBe(`bounded ${provider} --timeout 0 ${command} --help`)
      writeFileSync(after(args, '-o'), '{}')
      return fixture('codex-ok.jsonl')
    })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

it('probes and runs an npm symlink through its entry point with only its package visible', async () => {
  using _platform = vi.spyOn(os, 'platform').mockReturnValue('linux')
  const prefix = realpathSync(mkdtempSync(join(tmpdir(), 'codex-npm-')))
  try {
    const bin = join(prefix, 'bin')
    const pkg = join(prefix, 'lib/node_modules/no-mistakes')
    const entry = join(pkg, 'bin/no-mistakes.js')
    mkdirSync(bin)
    mkdirSync(dirname(entry), { recursive: true })
    writeFileSync(entry, '#!/bin/sh\necho "$0"\n', { mode: 0o700 })
    symlinkSync('../lib/node_modules/no-mistakes/bin/no-mistakes.js', join(bin, 'no-mistakes'))
    const exec = vi.fn<Exec>(async (_, args, options) => {
      if (args.includes('sandbox')) return 'no-mistakes 1'
      const profile = args.find((arg) => arg.startsWith('permissions.reviewer.filesystem='))
      expect(profile).toContain(`"${pkg}"="read"`)
      expect(profile).not.toContain(`"${dirname(pkg)}"=`)
      expect(profile).not.toContain(`"${bin}"=`)
      const output = execFileSync('no-mistakes', ['planning-impact', '--help'], {
        env: options?.env,
        encoding: 'utf8',
      })
      expect(output.trim()).toBe(entry)
      writeFileSync(after(args, '-o'), '{}')
      return fixture('codex-ok.jsonl')
    })
    await harness.run(request({ env: { PATH: `${bin}:/usr/bin:/bin` } }), exec)
    expect(exec.mock.calls[0]?.[1].slice(-2)).toEqual([entry, '--version'])
  } finally {
    rmSync(prefix, { recursive: true, force: true })
  }
})

it('probes the resolved standalone Linux binary without granting its directory', async () => {
  using _platform = vi.spyOn(os, 'platform').mockReturnValue('linux')
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'codex-cargo-')))
  try {
    const binary = join(root, 'versioned-cli')
    writeFileSync(binary, Buffer.from('7f454c46', 'hex'), { mode: 0o700 })
    symlinkSync(binary, join(root, 'no-mistakes'))
    const exec = vi.fn<Exec>(async (_, args) => {
      if (args.includes('sandbox')) return 'no-mistakes 1'
      writeFileSync(after(args, '-o'), '{}')
      return fixture('codex-ok.jsonl')
    })
    await harness.run(request({ env: { PATH: binary + ':' + root } }), exec)
    expect(exec.mock.calls[0]?.[1].slice(-2)).toEqual([binary, '--version'])
    const [, args = [], options] = exec.mock.calls[1] ?? []
    expect(options?.env?.CODE_REVIEWER_LAUNCHER).toBe(binary)
    const profile = args.find((arg) => arg.startsWith('permissions.reviewer.filesystem='))
    expect(profile).toContain(`"${binary}"="read"`)
    expect(profile).not.toContain(`"${root}"=`)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
