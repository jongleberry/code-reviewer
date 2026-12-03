import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs')>()),
  chmodSync: vi.fn(() => {
    throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
  }),
  appendFileSync: vi.fn(),
}))

import * as fs from 'node:fs'
import { createTrackerIo } from './io.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.clearAllMocks()
})

describe('append with a mode when the chmod fails', () => {
  it('throws the error and never appends to the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'io-chmod-'))
    dirs.push(dir)
    const path = join(dir, 'released.jsonl')
    writeFileSync(path, 'a\n')
    const io = createTrackerIo({ CODE_REVIEWER_STATE_DIR: dir })
    expect(() => io.append(path, 'b\n', 0o600)).toThrow('EPERM')
    expect(fs.appendFileSync).not.toHaveBeenCalled()
    expect(readFileSync(path, 'utf8')).toBe('a\n')
  })
})
