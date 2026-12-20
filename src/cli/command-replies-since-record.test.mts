import { mkdtempSync, readdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import type { JudgedCandidate } from '../review/replies/candidates.mts'
import type { ReplyPlan } from '../review/replies/select.mts'
import { saveSinceContext } from './command-replies-others.mts'

const HEAD = 'c'.repeat(40)
const plan = (candidates: JudgedCandidate[]) => ({ headSha: HEAD, candidates }) as ReplyPlan
const dirs: string[] = []
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), 'since-record-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('saveSinceContext', () => {
  it('records what a moved-head run showed the judging call', () => {
    const dir = join(scratch(), 'run')
    saveSinceContext(
      dir,
      plan([
        { thread: 'Q1', question: 'Cap?', why: 'Loops.', replies: [] },
        {
          thread: 'T1',
          sinceFiles: ['a.ts'],
          sinceOtherDiffs: [{ path: 'a.ts', diff: '+x' }],
        } as unknown as JudgedCandidate,
      ]),
    )
    const saved = JSON.parse(readFileSync(join(dir, `replies-since-${HEAD}.json`), 'utf8'))
    expect(saved).toEqual([
      { thread: 'T1', sinceFiles: ['a.ts'], sinceOtherDiffs: [{ path: 'a.ts', diff: '+x' }] },
    ])
  })

  it('writes nothing for a head that did not move, and survives an unwritable directory', () => {
    const dir = scratch()
    saveSinceContext(dir, plan([{ thread: 'Q1', question: 'Cap?', why: 'W', replies: [] }]))
    expect(readdirSync(dir)).toEqual([])
    const blocked = join(dir, 'file')
    writeFileSync(blocked, 'x')
    expect(() =>
      saveSinceContext(
        join(blocked, 'under'),
        plan([{ thread: 'T', sinceFiles: [] } as unknown as JudgedCandidate]),
      ),
    ).not.toThrow()
  })
})
