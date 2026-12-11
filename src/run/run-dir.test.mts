import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { ReviewDeps } from '../cli/deps.mts'
import { recordPosted } from '../tracker/record.mts'
import { HEAD, fakeDeps } from './fake-deps.mts'
import { postedRunDirFor, reserveRunDir, runDirFor } from './run-dir.mts'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-dir-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const row = (head: string, runDir: string | null, state = 'posted') =>
  `${JSON.stringify({ repo: 'Acme/Widgets', pr: 4, head, state, runDir })}\n`

/** Posts a review from `runDir` through the tracker's own writer, as `review --post` does. */
function post(deps: ReviewDeps, runDir: string) {
  mkdirSync(runDir, { recursive: true })
  recordPosted(deps.tracker(), {
    repo: 'Acme/Widgets',
    pr: 4,
    headSha: HEAD,
    input: join(runDir, 'review.json'),
    findings: [],
    outcome: {
      verdict: 'Approve',
      reviews: [],
      urls: [],
      placements: [],
      reviewIds: [],
      confirmed: true,
      event: 'APPROVE',
      warnings: [],
      textWarnings: [],
      tooLong: [],
      dismissed: [],
    },
  })
}

describe('run directories', () => {
  it('names a review of a changed description apart from the head review', () => {
    const { deps } = fakeDeps({ stateDir: root })
    const usual = runDirFor(deps, 'Acme/Widgets', 4, HEAD)
    expect(usual).toBe(join(root, 'runs', 'acme/widgets', `4-${HEAD.slice(0, 12)}`))
    expect(runDirFor(deps, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789')).toBe(`${usual}-dabcdef01`)
  })

  it('reserves a directory no other run has, skipping every one that exists', () => {
    const { deps } = fakeDeps({ stateDir: root })
    const base = runDirFor(deps, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789')
    expect(reserveRunDir(base)).toBe(base)
    // The second reservation of the same description is new, whatever the tracker holds yet.
    expect(reserveRunDir(base)).toBe(`${base}-2`)
    mkdirSync(`${base}-3`)
    expect(reserveRunDir(base)).toBe(`${base}-4`)
  })

  it('throws a failure other than a name already taken', () => {
    expect(() => reserveRunDir(join(root, 'x'.repeat(300)))).toThrow(/ENAMETOOLONG/u)
  })

  it('keeps the posted report of a run that a slower run of the same description raced', () => {
    const { deps } = fakeDeps({ stateDir: root })
    const base = runDirFor(deps, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789')
    // Both runs read the tracker before either posted; each reserves its own directory.
    const fast = reserveRunDir(base)
    const slow = reserveRunDir(base)
    writeFileSync(join(fast, 'report.json'), '{"fast":true}')
    writeFileSync(join(fast, 'evidence.json'), '[]')
    post(deps, fast)
    writeFileSync(join(slow, 'report.json'), '{"slow":true}')
    post(deps, slow)
    expect(readFileSync(join(fast, 'report.json'), 'utf8')).toBe('{"fast":true}')
    expect(readFileSync(join(fast, 'evidence.json'), 'utf8')).toBe('[]')
  })

  it('never takes a posted directory recorded through a symlink that is gone', () => {
    const link = `${root}-link`
    symlinkSync(root, link)
    const viaLink = fakeDeps({ stateDir: link }).deps
    const first = reserveRunDir(runDirFor(viaLink, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789'))
    post(viaLink, first)
    rmSync(link)
    const { deps } = fakeDeps({ stateDir: root })
    const base = runDirFor(deps, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789')
    expect(reserveRunDir(base)).toBe(`${base}-2`)
  })

  it('finds the run directory of the newest posted review of the head from the tracker', () => {
    const { deps } = fakeDeps({ stateDir: root })
    const rows = [
      row(HEAD, '/runs/first'),
      row(HEAD, '/runs/second'),
      row(HEAD, '/runs/held', 'reviewed'),
      row(HEAD, null),
      row('b'.repeat(40), '/runs/other-head'),
    ].join('')
    writeFileSync(join(root, 'reviews.jsonl'), rows)
    expect(postedRunDirFor(deps, 'acme/widgets', 4, HEAD)).toBe('/runs/second')
  })

  it('falls back to the head directory when no posted review is recorded', () => {
    const { deps } = fakeDeps({ stateDir: root })
    expect(postedRunDirFor(deps, 'acme/widgets', 4, HEAD)).toBe(
      runDirFor(deps, 'acme/widgets', 4, HEAD),
    )
  })
})
