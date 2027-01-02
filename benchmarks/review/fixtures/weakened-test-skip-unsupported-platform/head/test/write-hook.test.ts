import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

import { writeHook } from '../src/write-hook.ts'

async function hookPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'hook-'))
  onTestFinished(() => rm(dir, { recursive: true }))
  return join(dir, 'pre-commit')
}

it('writes the script', async () => {
  const path = await hookPath()
  await writeHook(path, '#!/bin/sh\nexit 0\n')
  expect(await readFile(path, 'utf8')).toBe('#!/bin/sh\nexit 0\n')
})

// Windows has no executable bit.
it.skipIf(process.platform === 'win32')('makes the script executable', async () => {
  const path = await hookPath()
  await writeHook(path, '#!/bin/sh\nexit 0\n')
  expect((await stat(path)).mode & 0o111).toBe(0o111)
})
