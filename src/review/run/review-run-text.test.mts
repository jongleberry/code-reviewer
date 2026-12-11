import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

import { runReview, type ReviewSteps } from './review.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it('stops before the claim when _run.md is broken, naming the file and entry', async () => {
  const references = mkdtempSync(join(tmpdir(), 'review-run-text-'))
  dirs.push(references)
  mkdirSync(join(references, 'pillars'))
  writeFileSync(join(references, 'pillars', '_run.md'), '# no entries\n')
  const claim = vi.fn(async () => ({ claimed: true }))
  // Only `claim` and `references` are reached: the check runs before anything else.
  const steps = { claim, references } as unknown as ReviewSteps
  await expect(
    runReview(steps, { repo: 'o/r', pr: 1, out: join(references, 'out'), tree: '/t', jobs: 1 }),
  ).rejects.toThrow(`${join(references, 'pillars', '_run.md')}: missing entry "skill-instruction"`)
  expect(claim).not.toHaveBeenCalled()
})
