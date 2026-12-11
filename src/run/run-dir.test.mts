import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { ReviewDeps } from '../cli/deps.mts'
import { recordPosted } from '../tracker/record.mts'
import { HEAD, fakeDeps } from './fake-deps.mts'
import { postedRunDirFor, runDirFor } from './run-dir.mts'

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

  it('gives a restored description a new directory, never one a posted review records', () => {
    const { deps } = fakeDeps({ stateDir: root })
    const usual = runDirFor(deps, 'Acme/Widgets', 4, HEAD)
    const first = runDirFor(deps, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789')
    writeFileSync(join(root, 'reviews.jsonl'), [row(HEAD, first), row(HEAD, usual)].join(''))
    expect(runDirFor(deps, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789')).toBe(`${first}-2`)
    // The head's own directory still resets by design, posted or not.
    expect(runDirFor(deps, 'Acme/Widgets', 4, HEAD)).toBe(usual)
    // `-3` exists, but only a held review and another head's row name it: it is reused.
    for (const dir of [first, `${first}-2`, `${first}-3`]) mkdirSync(dir, { recursive: true })
    const rows = [
      row(HEAD, first),
      row(HEAD, `${first}-2`),
      row(HEAD, `${first}-3`, 'reviewed'),
      row('b'.repeat(40), `${first}-3`),
      row(HEAD, null),
    ]
    writeFileSync(join(root, 'reviews.jsonl'), rows.join(''))
    expect(runDirFor(deps, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789')).toBe(`${first}-3`)
  })

  it('matches the absolute path the tracker records when the state directory is relative', () => {
    const { deps } = fakeDeps({ stateDir: relative(process.cwd(), root) })
    const first = runDirFor(deps, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789')
    expect(isAbsolute(first)).toBe(false)
    post(deps, first)
    expect(runDirFor(deps, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789')).toBe(`${first}-2`)
  })

  it('matches a posted directory reached through a symlink to the state directory', () => {
    const link = `${root}-link`
    symlinkSync(root, link)
    try {
      // The first review ran under the real path; the restored description runs through the link.
      const real = fakeDeps({ stateDir: root }).deps
      post(real, runDirFor(real, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789'))
      const { deps } = fakeDeps({ stateDir: link })
      const viaLink = join(link, 'runs', 'acme/widgets', `4-${HEAD.slice(0, 12)}-dabcdef01`)
      expect(runDirFor(deps, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789')).toBe(`${viaLink}-2`)
    } finally {
      rmSync(link)
    }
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
