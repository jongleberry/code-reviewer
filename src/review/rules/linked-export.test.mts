import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { fixture } from './__tests__/linked-code-fixture.mts'
import { CallTimeoutError } from '../../gh-cli/call-timeout.mts'
import { stageClone } from './linked-code.mts'

const extract = vi.hoisted(() => vi.fn<(args: string[]) => Promise<string>>())
vi.mock('../../gh-cli/index.mts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../gh-cli/index.mts')>()
  return {
    ...original,
    createCommandRunner: (...args: Parameters<typeof original.createCommandRunner>) => {
      const run = original.createCommandRunner(...args)
      return args[0] === 'tar' ? extract.mockImplementation(run) : run
    },
  }
})

it('cleans a failed export and still offers the configured rules', async () => {
  const { dir, out, name } = await fixture()
  const warnings: string[] = []
  const dest = join(out, 'rules', 'linked', name)
  mkdirSync(dest, { recursive: true })
  mkdirSync(join(dest, 'snapshot.tar'))
  const snapshot = await stageClone(out, name, { dir, ref: 'origin/trunk' }, warnings)
  expect(snapshot.codeHint).toBe('unavailable')
  expect(warnings[0]).toMatch(/could not export .*git archive exited with code \d+/u)
  expect(await snapshot.reader.read('AGENTS.md')).toBe('new')
  expect(existsSync(join(dest, 'tree'))).toBe(false)
})

it.each([
  [new CallTimeoutError('tar', 30_000, undefined), 'tar timed out after 30000 ms'],
  [Object.assign(new Error(), { code: 'ENOENT' }), 'tar failed (ENOENT)'],
  [new Error('unexpected'), 'tar failed: Error: unexpected'],
  ['unknown', 'tar failed: unknown'],
] as const)('reports extraction failures through stageClone: %s', async (error, message) => {
  const { dir, out, name } = await fixture()
  const warnings: string[] = []
  extract.mockRejectedValueOnce(error)
  const snapshot = await stageClone(out, name, { dir, ref: 'origin/trunk' }, warnings)
  expect(snapshot.codeHint).toBe('unavailable')
  expect(warnings[0]).toContain(message)
})
