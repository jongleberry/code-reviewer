import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import os, { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, vi } from 'vitest'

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
      const run = (...argv: string[]) =>
        execFileSync('no-mistakes', argv, { env: options?.env, encoding: 'utf8' }).trim()
      expect(run('importers', 'a.ts')).toBe(
        `30s|no-mistakes|${dir}/cache|--timeout 0 importers a.ts`,
      )
      expect(run('--jobs', '2', 'importers', '--', '--timeout')).toBe(
        `30s|no-mistakes|${dir}/cache|--timeout 0 --jobs 2 importers -- --timeout`,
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
