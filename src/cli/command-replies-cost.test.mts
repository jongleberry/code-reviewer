import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { VALUES, dropRoot, makeRoot, run, setup } from './command-replies-fake-io.mts'

beforeEach(makeRoot)

afterEach(() => {
  vi.restoreAllMocks()
  dropRoot()
})

describe('replies cost recording', () => {
  it.each([false, true])(
    'applies replies and skips cost recording without a local report (transcripts %s)',
    async (transcripts) => {
      const fake = setup({ noReport: true })
      if (transcripts) mkdirSync(join(fake.runDir, 'transcripts'), { recursive: true })
      const line = await run(fake)
      expect([line.outcome, line.costUsd, line.attention]).toEqual(['applied', 0.02, []])
      if (transcripts) expect(readdirSync(fake.runDir)).toEqual(['transcripts'])
    },
  )

  it('reports an unreadable report.json as a problem and still applies', async () => {
    const fake = setup({ noReport: true })
    mkdirSync(fake.runDir, { recursive: true })
    writeFileSync(join(fake.runDir, 'report.json'), '{')
    const line = await run(fake)
    expect(line.outcome).toBe('applied')
    expect(line.attention).toEqual([
      expect.stringContaining(`the cost was not added to ${fake.runDir}/report.json`),
    ])
  })

  it('adds no cost note without a local report when held, and when the head moved', async () => {
    const held = await run(setup({ noReport: true }), { ...VALUES, post: 'hold' })
    expect(held.attention.join(' ')).not.toContain('cost')
    const moved = await run(setup({ noReport: true, newHead: 'c'.repeat(40) }))
    expect(moved.attention).toEqual([])
  })
})
