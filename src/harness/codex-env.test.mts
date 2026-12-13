import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import os, { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, vi } from 'vitest'

import { importerBinary } from './codex-importer.mts'
import { harness } from './codex.mts'
import { after, fakeExec, fixture, request } from './codex-fake-io.mts'

it('uses the system path when PATH is unset on Linux', async () => {
  using _platform = vi.spyOn(os, 'platform').mockReturnValue('linux')
  vi.stubEnv('PATH', undefined)
  try {
    const exec = fakeExec('{"answer":4}')
    await harness.run(request(), exec)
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

it('bounds Linux importer queries outside no-mistakes and scopes the cache to the step', async () => {
  using _platform = vi.spyOn(os, 'platform').mockReturnValue('linux')
  const tools = mkdtempSync(join(tmpdir(), 'importer-tools-'))
  try {
    writeFileSync(join(tools, 'no-mistakes'), '#!/bin/sh\necho "$XDG_CACHE_HOME|$*"\n', {
      mode: 0o700,
    })
    writeFileSync(
      join(tools, 'timeout'),
      '#!/bin/sh\nprintf "%s|%s|" "$1" "$2"\nshift\nexec "$@"\n',
      {
        mode: 0o700,
      },
    )
    const path = `${tools}:/usr/bin:/bin`
    await harness.run(request({ env: { PATH: path } }), async (_, args, options) => {
      const dir = dirname(after(args, '-o'))
      expect(options?.env).toMatchObject({
        PATH: `${dir}:${path}`,
        CODE_REVIEWER_CACHE_HOME: join(dir, 'cache'),
      })
      const profile = args.find((arg) => arg.startsWith('permissions.reviewer.filesystem='))
      expect(options?.checkArgs).toContain(profile)
      expect(profile).toContain(`"${dir}/cache"="write"`)
      expect(profile).toContain(`"${dir}/no-mistakes"="read"`)
      expect(profile).toContain(`"${tools}/no-mistakes"="read"`)
      expect(profile).not.toContain(`"${dir}"=`)
      expect(profile).not.toContain(`"${tools}"=`)
      const run = (...argv: string[]) =>
        execFileSync('no-mistakes', argv, { env: options?.env, encoding: 'utf8' }).trim()
      expect(run('importers', 'a.ts')).toBe(
        `30s|${tools}/no-mistakes|${dir}/cache|--timeout 0 importers a.ts`,
      )
      expect(run('--jobs', '2', 'importers', '--', '--timeout')).toBe(
        `30s|${tools}/no-mistakes|${dir}/cache|--timeout 0 --jobs 2 importers -- --timeout`,
      )
      expect(run('importers', 'a.ts', '--timeout=5')).toBe('|importers a.ts --timeout=5')
      expect(run('resolve', 'a.ts')).toBe('|resolve a.ts')
      writeFileSync(after(args, '-o'), '{"answer":4}')
      return fixture('codex-ok.jsonl')
    })
  } finally {
    rmSync(tools, { recursive: true, force: true })
  }
})

it('resolves the native Linux binary behind a pnpm shim and ignores relative PATH entries', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'importer-bin-')))
  try {
    const shim = join(root, 'no-mistakes')
    const modules = join(root, 'node_modules')
    const target = join(modules, 'no-mistakes/bin/no-mistakes.js')
    const native = join(modules, `no-mistakes-linux-${process.arch}-gnu/bin/no-mistakes`)
    writeFileSync(shim, `# cmd-shim-target=${target}\n`, { mode: 0o700 })
    expect(importerBinary(root)).toBeUndefined()
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, '')
    expect(importerBinary(root)).toBeUndefined()
    mkdirSync(dirname(native), { recursive: true })
    writeFileSync(native, '', { mode: 0o700 })
    expect(importerBinary(`relative:${root}`)).toBe(native)
    writeFileSync(shim, Buffer.alloc(65537))
    expect(importerBinary(root)).toBe(shim)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it('skips unusable PATH entries and preserves the first executable through a symlink', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'importer-path-')))
  try {
    const first = join(root, 'first')
    const later = join(root, 'later')
    const target = join(root, 'versioned-cli')
    mkdirSync(join(root, 'no-mistakes'))
    for (const dir of [first, later]) mkdirSync(dir)
    writeFileSync(target, '', { mode: 0o700 })
    symlinkSync(target, join(first, 'no-mistakes'))
    writeFileSync(join(later, 'no-mistakes'), '', { mode: 0o700 })
    expect(importerBinary(`${target}:${root}:${first}:${later}`)).toBe(target)
    expect(importerBinary(`${target}:${later}`)).toBe(join(later, 'no-mistakes'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
