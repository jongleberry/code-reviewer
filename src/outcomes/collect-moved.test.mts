import { describe, expect, it } from 'vitest'

import { AppNotInstalledError, RepositoryMovedError } from '../gh-cli/index.mts'
import { collectOutcomes, type CollectOptions } from './collect.mts'
import { fakeGh, HEAD, io, OID, posted, review, seeded, thread } from './github-fake-io.mts'

const OPTIONS: CollectOptions = {
  repos: ['acme/widgets'],
  owner: undefined,
  pr: undefined,
  sinceDays: 30,
}

const NOT_FOUND = new Error('HTTP 404')

/** Two posted reviews under `acme/widgets`, a repository GitHub now names `acme-labs/widgets`. */
function movedSweep(oldName: () => Error) {
  const gh = fakeGh(
    {
      7: { reviews: [review(100)], threads: [thread({ id: 1, resolved: true })] },
      8: { reviews: [review(101)] },
    },
    { files: [{ filename: 'src/a.ts', patch: '@@ -13,1 +13,1 @@\n-a\n+b\n' }] },
  )
  const runs: string[] = []
  const clones: string[] = []
  const fake = io(
    {
      run: (owner, name) => {
        runs.push(`${owner}/${name}`)
        // Like the App runner: the token lookup fails when a command runs, not when it is built.
        return owner === 'acme'
          ? async () => {
              throw oldName()
            }
          : gh.run
      },
      findClone: async (repo) => (clones.push(repo), undefined),
    },
    gh,
  )
  const tracker = seeded(
    posted(),
    posted({ pr: 8, reviewId: 101, postedAt: '2026-06-08T12:00:00.000Z' }),
  )
  return { found: collectOutcomes(OPTIONS, tracker, fake), gh, runs, clones }
}

describe('a repository GitHub moved', () => {
  it('reads its pull requests under the new name and keeps the recorded name in rows', async () => {
    const sweep = movedSweep(
      () => new RepositoryMovedError('acme', 'widgets', 'acme-labs/widgets', NOT_FOUND),
    )
    const found = await sweep.found
    expect(found.unread).toEqual([])
    expect(found.rows).toHaveLength(1)
    expect(found.rows[0]).toMatchObject({ repo: 'acme/widgets', outcome: 'fixed' })
    expect(found.rows[0]?.key.startsWith('acme/widgets#7/')).toBe(true)
    expect(found.problems).toEqual([
      'acme/widgets was moved to acme-labs/widgets; its pull requests are read under the new name for the rest of this run.',
    ])
    // The old name is tried once; the second pull request goes straight to the new one.
    expect(sweep.runs.filter((name) => name === 'acme/widgets')).toHaveLength(1)
    // No clone under the new name, so one whose origin still has the old name is looked for.
    expect(sweep.clones).toEqual(['acme-labs/widgets', 'acme/widgets'])
    expect(sweep.gh.calls.every((args) => !args.includes('owner=acme'))).toBe(true)
    expect(sweep.gh.calls).toContainEqual([
      'api',
      `repos/acme-labs/widgets/compare/${OID}...${HEAD}`,
    ])
  })

  it('uses a clone whose origin still has the old name', async () => {
    const gh = fakeGh({
      7: { reviews: [review(100)], threads: [thread({ id: 1, resolved: true })] },
    })
    const fake = io(
      {
        run: (owner, name) =>
          owner === 'acme'
            ? async () => {
                throw new RepositoryMovedError('acme', name, 'acme-labs/widgets', NOT_FOUND)
              }
            : gh.run,
        findClone: async (repo) => (repo === 'acme/widgets' ? '/clones/widgets' : undefined),
        git: async (args) => (args[2] === 'merge-base' ? OID : '@@ -13 +13 @@\n-a\n+b\n'),
      },
      gh,
    )
    const found = await collectOutcomes(OPTIONS, seeded(), fake)
    expect(found.rows[0]?.outcome).toBe('fixed')
    expect(gh.calls.some((args) => args[1]?.includes('/compare/'))).toBe(false)
  })

  it('searches a pull request reviewed before and after the move for misses once, under one key whatever the case', async () => {
    const threads = [
      thread({ id: 9, author: 'coderabbitai[bot]', outdated: true, path: 'src/b.ts' }),
    ]
    const gh = fakeGh({ 7: { reviews: [review(100), review(101)], threads } })
    const fake = io(
      {
        run: (owner, name) =>
          owner === 'acme'
            ? async () => {
                throw new RepositoryMovedError('acme', name, 'Acme-Labs/Widgets', NOT_FOUND)
              }
            : gh.run,
      },
      gh,
    )
    const tracker = seeded(
      posted(),
      posted({ repo: 'acme-labs/widgets', reviewId: 101, head: 'f'.repeat(40) }),
    )
    const found = await collectOutcomes({ ...OPTIONS, repos: [] }, tracker, fake)
    expect(found.misses.map((miss) => miss.key)).toEqual(['acme-labs/widgets#7/thread/9'])
  })

  it('searches a moved pull request for misses from a group with a review of ours, not one whose review is gone', async () => {
    // Thread 3 is this reviewer's own; a search with no review of ours would count it as a miss.
    const threads = [
      thread({ id: 3, review: 101, outdated: true, path: 'src/c.ts' }),
      thread({ id: 9, author: 'coderabbitai[bot]', outdated: true, path: 'src/b.ts' }),
    ]
    // Review 100, recorded under the old name, is no longer on the pull request.
    const gh = fakeGh({ 7: { reviews: [review(101)], threads } })
    const fake = io(
      {
        run: (owner, name) =>
          owner === 'acme'
            ? async () => {
                throw new RepositoryMovedError('acme', name, 'Acme-Labs/Widgets', NOT_FOUND)
              }
            : gh.run,
      },
      gh,
    )
    const tracker = seeded(
      posted(),
      posted({ repo: 'acme-labs/widgets', reviewId: 101, head: 'f'.repeat(40) }),
    )
    const found = await collectOutcomes({ ...OPTIONS, repos: [] }, tracker, fake)
    expect(found.misses.map((miss) => miss.key)).toEqual(['acme-labs/widgets#7/thread/9'])
  })

  it('looks for an old-name clone even after a lookup under the new name found none', async () => {
    const gh = fakeGh({
      7: { reviews: [review(100)], threads: [thread({ id: 1, resolved: true })] },
      8: {
        reviews: [review(101)],
        threads: [thread({ id: 2, resolved: true, review: 101, path: 'src/b.ts' })],
      },
    })
    const looked: string[] = []
    const fake = io(
      {
        run: (owner, name) =>
          owner === 'acme'
            ? async () => {
                throw new RepositoryMovedError('acme', name, 'acme-labs/widgets', NOT_FOUND)
              }
            : gh.run,
        findClone: async (repo) => (looked.push(repo), undefined),
      },
      gh,
    )
    // The pull request recorded under the new name is newer, so it is read first.
    const tracker = seeded(
      posted(),
      posted({
        repo: 'acme-labs/widgets',
        pr: 8,
        reviewId: 101,
        postedAt: '2026-06-09T13:00:00.000Z',
      }),
    )
    await collectOutcomes({ ...OPTIONS, repos: [] }, tracker, fake)
    expect(looked).toEqual(['acme-labs/widgets', 'acme-labs/widgets', 'acme/widgets'])
  })

  it('still fails a pull request when the App is not installed and the name did not move', async () => {
    const sweep = movedSweep(() => new AppNotInstalledError('acme', 'widgets', NOT_FOUND))
    const found = await sweep.found
    expect(found.rows).toEqual([])
    expect(found.unread).toHaveLength(2)
    expect(found.unread[0]).toMatch(/^acme\/widgets#7: The GitHub App is configured but not/u)
    expect(sweep.gh.calls).toEqual([])
  })
})
