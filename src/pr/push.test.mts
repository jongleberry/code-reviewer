import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { classifyPush } from './push.mts'
import { pullRepository } from './repo-fake-io.mts'

let repo: Awaited<ReturnType<typeof pullRepository>>
beforeEach(async () => {
  repo = await pullRepository()
})
afterEach(() => repo.remove())

const config = () => ({ repo: 'o/r', pr: 7, tree: repo.tree, gh: repo.gh })

describe('classifyPush', () => {
  it('classifies the push against the current base and head of the pull request', async () => {
    const reviewed = await repo.sha('pr')
    await repo.git('checkout', '-q', 'main')
    await repo.commit('other.txt', 'from main\n')
    await repo.git('checkout', '-q', 'pr')
    await repo.git('merge', '-q', '--no-edit', 'main')
    const found = await classifyPush(config(), reviewed)
    expect(found).toMatchObject({
      repo: 'o/r',
      pr: 7,
      kind: 'base-merges-only',
      reviewedSha: reviewed,
      baseSha: await repo.sha('main'),
      headSha: await repo.sha('pr'),
    })
    expect(found.incoming?.diff).toContain('from main')
  })

  it('is unchanged, not a real change, when the head has not moved', async () => {
    const found = await classifyPush(config(), await repo.sha('pr'))
    expect(found).toMatchObject({ kind: 'unchanged', mergesTotal: 0 })
  })
})
