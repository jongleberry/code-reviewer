import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { snapReviewNote } from '../review-payload/index.mts'
import { collectOutcomes, type CollectOptions } from './collect.mts'
import { fakeGh, io, posted, review, seeded, thread, BODY, TOUCHED } from './github-fake-io.mts'

const OPTIONS: CollectOptions = {
  repos: ['acme/widgets'],
  owner: undefined,
  pr: undefined,
  sinceDays: 30,
}

describe('check', () => {
  const run = (checks: unknown[] | undefined) => {
    const runDir = join(seeded().dir, 'run')
    const tracker = seeded(posted({ runDir }))
    tracker.write(
      join(runDir, 'verifier.json'),
      JSON.stringify({
        findings: [{ path: 'src/old.ts', title: 'Missing check' }],
        sources: [[0]],
        ...(checks === undefined ? {} : { checks }),
      }),
    )
    const body = `${snapReviewNote('src/old.ts', 3)}\n\n${BODY()}`
    const gh = fakeGh({ 7: { reviews: [review(100)], threads: [thread({ id: 1, body })] } })
    return collectOutcomes(OPTIONS, tracker, io({ git: async () => TOUCHED }, gh))
  }

  it('carries the targeted check behind a finding onto its row', async () => {
    const found = await run(['target:fixture-check'])
    expect(found.rows[0]).toMatchObject({ check: 'target:fixture-check' })
  })

  it('leaves the check null for a finding no targeted check raised, or a run saved before it was recorded', async () => {
    expect((await run([null])).rows[0]?.check).toBeNull()
    expect((await run(undefined)).rows[0]?.check).toBeNull()
  })
})
