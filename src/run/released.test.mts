import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createTrackerIo } from '../tracker/io.mts'
import { appendRow } from '../tracker/store.mts'
import type { TrackerIo, TrackerRow } from '../tracker/types.mts'
import { HELD_FILE, readReleased, resetRunDir, type HeldRecord } from './released.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tracker(): TrackerIo {
  const dir = mkdtempSync(join(tmpdir(), 'released-'))
  dirs.push(dir)
  return createTrackerIo({ CODE_REVIEWER_STATE_DIR: join(dir, 'state') })
}

const BLANK = {
  title: null,
  author: null,
  mode: null,
  verdict: null,
  counts: null,
  questions: null,
  costUsd: null,
  startedAt: null,
  finishedAt: null,
  reason: null,
  reviewUrl: null,
  reviewId: null,
  event: null,
  downgraded: null,
  postedAt: null,
  runDir: null,
} as const

/** A run that held for `record.rules`, and was posted when `postedAt` is given. */
function heldRun(io: TrackerIo, head: string, record: HeldRecord, postedAt?: string) {
  const runDir = join(io.dir, 'runs', 'acme', `4-${head}`)
  mkdirSync(runDir, { recursive: true })
  writeFileSync(join(runDir, HELD_FILE), JSON.stringify(record))
  const key = { repo: 'acme/widgets', pr: 4, head }
  appendRow(io, { ...BLANK, ...key, state: 'reviewed', runDir } as TrackerRow)
  if (postedAt !== undefined) {
    appendRow(io, { ...BLANK, ...key, state: 'posted', runDir, postedAt } as TrackerRow)
  }
}

const DAY1 = '2026-12-01T00:00:00.000Z'
const DAY2 = '2026-12-02T00:00:00.000Z'

describe('readReleased', () => {
  it('reads the carried rules of a held run a person posted, with its size', () => {
    const io = tracker()
    const rules = ['large-change', 'flagged', 'risky-change']
    heldRun(io, 'aaaa', { rules, files: 669, lines: 9000 }, DAY1)
    expect(readReleased(io, 'Acme/Widgets', 4)).toEqual({
      'large-change': { head: 'aaaa', files: 669, lines: 9000 },
      'risky-change': { head: 'aaaa', files: 669, lines: 9000 },
    })
  })

  it('never carries unclear-intent, flagged or partial-failure', () => {
    const io = tracker()
    const rules = ['unclear-intent', 'flagged', 'partial-failure']
    heldRun(io, 'aaaa', { rules, files: 1, lines: 1 }, DAY1)
    expect(readReleased(io, 'acme/widgets', 4)).toEqual({})
  })

  it('ignores a held run nobody posted, and another pull request', () => {
    const io = tracker()
    heldRun(io, 'aaaa', { rules: ['large-change'], files: 60, lines: 1 })
    expect(readReleased(io, 'acme/widgets', 4)).toEqual({})
    heldRun(io, 'bbbb', { rules: ['large-change'], files: 60, lines: 1 }, DAY1)
    expect(readReleased(io, 'acme/widgets', 5)).toEqual({})
    expect(readReleased(io, 'acme/other', 4)).toEqual({})
  })

  it('ignores a posted run that was never held', () => {
    const io = tracker()
    const runDir = join(io.dir, 'runs', 'acme', '4-cccc')
    mkdirSync(runDir, { recursive: true })
    const row = { ...BLANK, repo: 'acme/widgets', pr: 4, head: 'cccc', state: 'posted' }
    appendRow(io, { ...row, runDir, postedAt: DAY1 } as TrackerRow)
    expect(readReleased(io, 'acme/widgets', 4)).toEqual({})
  })

  it('uses the latest release of a rule', () => {
    const io = tracker()
    heldRun(io, 'bbbb', { rules: ['large-change'], files: 900, lines: 5 }, DAY2)
    heldRun(io, 'aaaa', { rules: ['large-change'], files: 669, lines: 5 }, DAY1)
    expect(readReleased(io, 'acme/widgets', 4)['large-change']?.head).toBe('bbbb')
  })
})

describe('resetRunDir', () => {
  it('empties the run directory but keeps held.json, so a forced re-run keeps the release', () => {
    const io = tracker()
    const record = { rules: ['large-change'], files: 669, lines: 5 }
    heldRun(io, 'aaaa', record, DAY1)
    const runDir = join(io.dir, 'runs', 'acme', '4-aaaa')
    writeFileSync(join(runDir, 'review.json'), '{}')
    resetRunDir(runDir)
    expect(existsSync(join(runDir, 'review.json'))).toBe(false)
    expect(JSON.parse(readFileSync(join(runDir, HELD_FILE), 'utf8'))).toEqual(record)
    expect(readReleased(io, 'acme/widgets', 4)['large-change']?.head).toBe('aaaa')
  })

  it('creates a missing run directory', () => {
    const runDir = join(tracker().dir, 'runs', 'acme', '4-new')
    resetRunDir(runDir)
    expect(existsSync(runDir)).toBe(true)
  })
})
