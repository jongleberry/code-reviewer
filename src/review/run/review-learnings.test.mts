import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { LearningsClient } from '../../learnings/client.mts'
import { DEFAULT_STEP_MODELS } from '../models.mts'
import { startLearnings } from './review-learnings.mts'
import type { ReviewSteps } from './review-support.mts'

const REFERENCES = fileURLToPath(new URL('../../../skills/review/references', import.meta.url))

const summary = (id: string) => ({
  id,
  title: `title ${id}`,
  description: 'd',
  paths: ['/src/a.ts'],
  branch: null,
})

const search = vi.fn(async () => [summary('a'), summary('b')])
const client = (): LearningsClient => ({
  search,
  write: vi.fn(),
  get: async (id: string) => ({ ...summary(id), markdown: `text ${id}` }),
})

let out = ''
afterEach(() => rmSync(out, { recursive: true, force: true }))

const run = (steps: Pick<ReviewSteps, 'exec' | 'learnings'>) => {
  out = mkdtempSync(join(tmpdir(), 'learnings-'))
  return startLearnings({ ...steps, references: REFERENCES } as ReviewSteps, {
    out,
    repo: 'acme/web',
    title: 'Add widget',
    tree: '/tree',
    baseSha: 'b'.repeat(40),
    headSha: 'h'.repeat(40),
    settings: {},
    models: DEFAULT_STEP_MODELS,
  })
}

const saved = () => JSON.parse(readFileSync(join(out, 'learnings.json'), 'utf8')) as unknown

describe('startLearnings', () => {
  it('reads nothing, writes nothing and calls nothing without a learnings service', async () => {
    const exec = vi.fn(async () => '')
    expect(await run({ exec })).toBeUndefined()
    expect(exec).not.toHaveBeenCalled()
  })

  it('searches the changed paths of the range, keeps what the model picks, and saves it', async () => {
    const service = client()
    const exec = vi.fn(async (command: string, args: string[]) =>
      command === 'git'
        ? 'src/a.ts\0docs/b.md\0'
        : JSON.stringify({
            type: 'result',
            total_cost_usd: 0.001,
            structured_output: { applies: [{ id: 'b', why: 'edits a.ts' }] },
            args,
          }),
    )
    const read = await run({ exec, learnings: service })
    expect(read?.kept.map((learning) => learning.id)).toEqual(['b'])
    expect(exec.mock.calls[0]).toEqual([
      'git',
      ['diff', '--no-ext-diff', '--name-only', '-z', `${'b'.repeat(40)}...${'h'.repeat(40)}`],
      { cwd: '/tree' },
    ])
    expect(search).toHaveBeenCalledWith({
      repository: 'acme/web',
      paths: ['src/a.ts', 'docs/b.md'],
    })
    expect(saved()).toEqual({
      offered: 2,
      kept: [{ id: 'b', title: 'title b', why: 'edits a.ts' }],
      usage: expect.objectContaining({ costUsd: 0.001 }),
      model: 'haiku',
      ran: { harness: 'claude', model: 'haiku', waitedMs: 0 },
    })
  })

  it('saves why the read failed and returns no learnings when git cannot list the paths', async () => {
    const exec = vi.fn(async () => {
      throw new Error('bad revision')
    })
    const read = await run({ exec, learnings: client() })
    expect(read).toEqual({ offered: 0, kept: [], error: 'bad revision', usage: null })
    expect(saved()).toEqual({ offered: 0, kept: [], error: 'bad revision', usage: null })
  })
})
