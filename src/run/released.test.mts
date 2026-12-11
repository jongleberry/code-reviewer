import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createTrackerIo } from '../tracker/io.mts'
import type { TrackerIo } from '../tracker/types.mts'
import {
  HELD_FILE,
  RELEASED_FILE,
  readReleased,
  recordRelease,
  resetRunDir,
  type HeldRecord,
} from './released.mts'
import { recordHeld } from './decide.mts'
import type { ReviewDeps } from '../cli/deps.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tracker(): TrackerIo {
  const dir = mkdtempSync(join(tmpdir(), 'released-'))
  dirs.push(dir)
  return createTrackerIo({ CODE_REVIEWER_STATE_DIR: join(dir, 'state') })
}

/** A run directory whose run held for `record.rules`. */
function heldRun(io: TrackerIo, head: string, record: HeldRecord): string {
  const runDir = join(io.dir, 'runs', 'acme', `4-${head}`)
  mkdirSync(runDir, { recursive: true })
  writeFileSync(join(runDir, HELD_FILE), JSON.stringify(record))
  return runDir
}

/** The review id the hold was decided on, and the one `post` normally finds in the posted file. */
const HELD_ID = 'review-1'

const release = (
  io: TrackerIo,
  head: string,
  record: HeldRecord,
  pr = 4,
  posted: string | null = HELD_ID,
) =>
  recordRelease(io, {
    repo: 'acme/widgets',
    pr,
    head,
    input: join(heldRun(io, head, record), 'review.json'),
    reviewId: posted ?? undefined,
  })

const RECORD: HeldRecord = { rules: ['cut-short', 'flagged'], reviewId: HELD_ID }

describe('recordRelease and readReleased', () => {
  it('reads the carried rules of a held run a person posted', () => {
    const io = tracker()
    release(io, 'aaaa', RECORD)
    expect(readReleased(io, 'Acme/Widgets', 4)).toEqual({ 'cut-short': { head: 'aaaa' } })
  })

  it('reads a release recorded before the size and name rules went, ignoring those rules', () => {
    const io = tracker()
    const old = {
      repo: 'acme/widgets',
      pr: 4,
      head: 'aaaa',
      rules: ['large-change', 'risky-change', 'not-app-identity'],
      files: 669,
      lines: 9000,
      postedAt: '2026-12-01T00:00:00.000Z',
    }
    io.append(join(io.dir, RELEASED_FILE), `${JSON.stringify(old)}\n`, 0o600)
    expect(readReleased(io, 'acme/widgets', 4)).toEqual({ 'not-app-identity': { head: 'aaaa' } })
  })

  it('never carries unclear-intent, flagged, partial-failure or text-too-long', () => {
    const io = tracker()
    const rules = ['unclear-intent', 'flagged', 'partial-failure', 'text-too-long']
    release(io, 'aaaa', { rules })
    expect(existsSync(join(io.dir, RELEASED_FILE))).toBe(false)
    expect(readReleased(io, 'acme/widgets', 4)).toEqual({})
  })

  it('records nothing for a run with no held.json, and reads nothing without a file', () => {
    const io = tracker()
    recordRelease(io, { repo: 'acme/widgets', pr: 4, head: 'cccc', input: join(io.dir, 'x.json') })
    expect(existsSync(join(io.dir, RELEASED_FILE))).toBe(false)
    expect(readReleased(io, 'acme/widgets', 4)).toEqual({})
  })

  it('does not release another pull request or repository', () => {
    const io = tracker()
    release(io, 'bbbb', RECORD)
    expect(readReleased(io, 'acme/widgets', 5)).toEqual({})
    expect(readReleased(io, 'acme/other', 4)).toEqual({})
  })

  it('uses the newest release of a rule, and skips a malformed line', () => {
    const io = tracker()
    release(io, 'aaaa', RECORD)
    writeFileSync(
      join(io.dir, RELEASED_FILE),
      `not json\n${readFileSync(join(io.dir, RELEASED_FILE), 'utf8')}`,
    )
    release(io, 'bbbb', RECORD)
    const released = readReleased(io, 'acme/widgets', 4)['cut-short']
    expect(released?.head).toBe('bbbb')
  })

  it('keeps a release when a later run of the pull request holds for different rules', () => {
    const io = tracker()
    release(io, 'aaaa', RECORD)
    const later = join(io.dir, 'runs', 'acme', '4-bbbb')
    mkdirSync(later, { recursive: true })
    recordHeld(
      { tracker: () => io } as unknown as ReviewDeps,
      later,
      [{ rule: 'flagged', why: '' }],
      null,
    )
    expect(readReleased(io, 'acme/widgets', 4)['cut-short']?.head).toBe('aaaa')
  })
})

describe('the review that was held', () => {
  it.each([
    ['another draft of the head', 'review-2'],
    ['a review with no reviewId', null],
  ])('releases nothing when the posted review is %s', (_, posted) => {
    const io = tracker()
    release(io, 'aaaa', RECORD, 4, posted)
    expect(existsSync(join(io.dir, RELEASED_FILE))).toBe(false)
  })

  it('releases nothing from a held.json that kept no reviewId', () => {
    const io = tracker()
    const { reviewId: _id, ...old } = RECORD
    release(io, 'aaaa', old)
    expect(existsSync(join(io.dir, RELEASED_FILE))).toBe(false)
  })

  it('releases nothing from a held.json with no carried rule', () => {
    const io = tracker()
    release(io, 'aaaa', { ...RECORD, rules: ['flagged'] })
    expect(existsSync(join(io.dir, RELEASED_FILE))).toBe(false)
  })

  it.skipIf(process.platform === 'win32')(
    'writes the ledger with mode 0600, also when it already existed',
    () => {
      const io = tracker()
      release(io, 'aaaa', RECORD)
      const path = join(io.dir, RELEASED_FILE)
      expect(statSync(path).mode & 0o777).toBe(0o600)
      chmodSync(path, 0o644)
      release(io, 'bbbb', RECORD)
      expect(statSync(path).mode & 0o777).toBe(0o600)
    },
  )
})

describe('resetRunDir', () => {
  it('empties the run directory but keeps held.json, so a forced re-run can still be posted', () => {
    const io = tracker()
    const runDir = heldRun(io, 'aaaa', RECORD)
    writeFileSync(join(runDir, 'review.json'), '{}')
    resetRunDir(runDir)
    expect(existsSync(join(runDir, 'review.json'))).toBe(false)
    expect(JSON.parse(readFileSync(join(runDir, HELD_FILE), 'utf8'))).toEqual(RECORD)
  })

  it('keeps a recorded release through a forced re-run of its head', () => {
    const io = tracker()
    release(io, 'aaaa', RECORD)
    resetRunDir(join(io.dir, 'runs', 'acme', '4-aaaa'))
    expect(readReleased(io, 'acme/widgets', 4)['cut-short']?.head).toBe('aaaa')
  })

  it('creates a missing run directory', () => {
    const runDir = join(tracker().dir, 'runs', 'acme', '4-new')
    resetRunDir(runDir)
    expect(existsSync(runDir)).toBe(true)
  })
})
