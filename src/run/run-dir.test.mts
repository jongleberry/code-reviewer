import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { HEAD, fakeDeps } from './fake-deps.mts'
import { postedRunDirFor, runDirFor } from './run-dir.mts'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-dir-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const row = (head: string, runDir: string | null, state = 'posted') =>
  `${JSON.stringify({ repo: 'Acme/Widgets', pr: 4, head, state, runDir })}\n`

describe('run directories', () => {
  it('names a review of a changed description apart from the head review', () => {
    const { deps } = fakeDeps({ stateDir: root })
    const usual = runDirFor(deps, 'Acme/Widgets', 4, HEAD)
    expect(usual).toBe(join(root, 'runs', 'acme/widgets', `4-${HEAD.slice(0, 12)}`))
    expect(runDirFor(deps, 'Acme/Widgets', 4, HEAD, 'abcdef0123456789')).toBe(`${usual}-dabcdef01`)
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
