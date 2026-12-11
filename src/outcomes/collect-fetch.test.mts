import { describe, expect, it, vi } from 'vitest'

import { COMPARE_FILE_CAP } from './changed.mts'
import { collectOutcomes, type CollectOptions } from './collect.mts'
import { fakeGh, HEAD, io, OID, review, seeded, thread, TOUCHED } from './github-fake-io.mts'

const OPTIONS: CollectOptions = {
  repos: ['acme/widgets'],
  owner: undefined,
  pr: undefined,
  sinceDays: 30,
}

const compare = (patch: string) => ({ files: [{ filename: 'src/a.ts', patch }] })
const compares = (gh: ReturnType<typeof fakeGh>) =>
  gh.calls.filter((args) => args[1]?.includes('/compare/'))

describe('a clone that lacks the commented commit', () => {
  const three = [1, 2, 3].map((id) => thread({ id, resolved: true }))
  const pull = () =>
    fakeGh({ 7: { reviews: [review(100)], threads: three } }, compare('@@ -12 +12 @@\n-a\n+b\n'))
  /** The clone holds `HEAD` only until a fetch brings in `OID`, when `fetches` lets it. */
  function clone(fetches: boolean, logFails = false) {
    const calls: string[][] = []
    let fetched = false
    const git = async (args: string[]) => {
      calls.push(args)
      if (args[2] === 'fetch') {
        if (!fetches) throw new Error('not our ref')
        fetched = true
        return ''
      }
      if (args[2] === 'cat-file') {
        if (args[4] === `${HEAD}^{commit}` || fetched) return ''
        throw new Error('missing')
      }
      if (!fetched || logFails) throw new Error(`bad object ${OID}`)
      return TOUCHED
    }
    return { git, calls }
  }

  it('fetches the missing commit once for every thread on it and answers from git', async () => {
    const gh = pull()
    const { git, calls } = clone(true)
    const findClone = vi.fn(async () => '/clones/widgets')
    const found = await collectOutcomes(OPTIONS, seeded(), io({ git, findClone }, gh))
    expect(found.rows.map((row) => row.outcome)).toEqual(['fixed', 'fixed', 'fixed'])
    expect(calls.filter((args) => args[2] === 'fetch')).toEqual([
      [
        '-C',
        '/clones/widgets',
        'fetch',
        '--quiet',
        '--no-tags',
        '--no-write-fetch-head',
        '--recurse-submodules=no',
        'origin',
        OID,
      ],
    ])
    expect(compares(gh)).toEqual([])
    expect(findClone).toHaveBeenCalledTimes(1)
    expect(found.problems).toEqual([])
  })

  it('reads one patch for every thread on the same file and commit pair', async () => {
    const gh = pull()
    const calls: string[][] = []
    const git = async (args: string[]) => (calls.push(args), TOUCHED)
    const found = await collectOutcomes(OPTIONS, seeded(), io({ git }, gh))
    expect(found.rows.map((row) => row.outcome)).toEqual(['fixed', 'fixed', 'fixed'])
    expect(calls.filter((args) => args[3] === 'diff')).toHaveLength(1)
  })

  it('fetches once for threads on two files of the same commits, and reads each file once', async () => {
    const threads = [
      thread({ id: 1, resolved: true }),
      thread({ id: 2, resolved: true, path: 'src/b.ts' }),
    ]
    const gh = fakeGh({ 7: { reviews: [review(100)], threads } })
    const { git, calls } = clone(true)
    const found = await collectOutcomes(OPTIONS, seeded(), io({ git }, gh))
    expect(found.rows.map((row) => row.outcome)).toEqual(['fixed', 'fixed'])
    expect(calls.filter((args) => args[2] === 'fetch')).toHaveLength(1)
    expect(compares(gh)).toEqual([])
  })

  it('when the fetch fails, notes it once and asks the API once for the shared commits', async () => {
    const gh = pull()
    const { git, calls } = clone(false)
    const found = await collectOutcomes(OPTIONS, seeded(), io({ git }, gh))
    expect(found.rows.map((row) => row.outcome)).toEqual(['fixed', 'fixed', 'fixed'])
    expect(calls.filter((args) => args[2] === 'fetch')).toHaveLength(1)
    expect(compares(gh)).toHaveLength(1)
    expect(found.problems).toHaveLength(1)
    expect(found.problems[0]).toContain(`could not fetch ${OID} into /clones/widgets`)
  })

  it('asks the API when git still fails after the fetch', async () => {
    const gh = pull()
    const { git, calls } = clone(true, true)
    const found = await collectOutcomes(OPTIONS, seeded(), io({ git }, gh))
    expect(found.rows.map((row) => row.outcome)).toEqual(['fixed', 'fixed', 'fixed'])
    // Git was asked again after the fetch, and only then the API.
    const fetchAt = calls.findIndex((args) => args.includes('fetch'))
    expect(calls.slice(fetchAt + 1).some((args) => args.includes('diff'))).toBe(true)
    expect(compares(gh)).toHaveLength(1)
  })

  it('does not fetch again for a second file when git still fails after the first fetch', async () => {
    const threads = [
      thread({ id: 1, resolved: true }),
      thread({ id: 2, resolved: true, path: 'src/b.ts' }),
    ]
    const files = [
      { filename: 'src/a.ts', patch: '@@ -12 +12 @@\n-a\n+b\n' },
      { filename: 'src/b.ts', patch: '@@ -12 +12 @@\n-a\n+b\n' },
    ]
    const gh = fakeGh({ 7: { reviews: [review(100)], threads } }, { files })
    const { git, calls } = clone(true, true)
    await collectOutcomes(OPTIONS, seeded(), io({ git }, gh))
    expect(calls.filter((args) => args[2] === 'fetch')).toHaveLength(1)
  })

  it('does not fetch when the clone has both commits and git fails for another reason', async () => {
    const gh = pull()
    const calls: string[][] = []
    const git = async (args: string[]) => {
      calls.push(args)
      if (args[2] === 'cat-file') return ''
      throw new Error('file src/a.ts has only 3 lines')
    }
    const found = await collectOutcomes(OPTIONS, seeded(), io({ git }, gh))
    expect(found.rows.map((row) => row.outcome)).toEqual(['fixed', 'fixed', 'fixed'])
    expect(calls.some((args) => args[2] === 'fetch')).toBe(false)
    expect(compares(gh)).toHaveLength(1)
  })

  it('a commit GitHub no longer has does not mark the shared head missing for other threads', async () => {
    const GONE = 'c'.repeat(40)
    const threads = [
      thread({ id: 1, resolved: true, oid: GONE }),
      thread({ id: 2, resolved: true }),
    ]
    const gh = fakeGh(
      { 7: { reviews: [review(100)], threads } },
      compare('@@ -12 +12 @@\n-a\n+b\n'),
    )
    const held = new Set<string>()
    const fetches: string[][] = []
    const git = async (args: string[]) => {
      if (args[2] === 'fetch') {
        fetches.push(args.slice(8))
        if (args.includes(GONE)) throw new Error('not our ref')
        for (const sha of args.slice(8)) held.add(sha)
        return ''
      }
      if (args[2] === 'cat-file') {
        if (held.has((args[4] as string).replace('^{commit}', ''))) return ''
        throw new Error('missing')
      }
      const range = args.find((arg) => arg.includes('...')) as string
      if (!range.split('...').every((sha) => held.has(sha))) {
        throw new Error('bad object')
      }
      return TOUCHED
    }
    const found = await collectOutcomes(OPTIONS, seeded(), io({ git }, gh))
    expect(found.rows.map((row) => row.outcome)).toEqual(['fixed', 'fixed'])
    expect(fetches).toEqual([[GONE, HEAD], [GONE], [HEAD], [OID]])
    // Only the lost commit's thread asked the API.
    expect(compares(gh).map((args) => args[1])).toEqual([
      `repos/acme/widgets/compare/${GONE}...${HEAD}`,
    ])
    expect(found.problems).toEqual([
      expect.stringContaining(`could not fetch ${GONE} into /clones/widgets`),
    ])
  })

  it('fetches nothing more into a clone after a fetch times out, and the API answers', async () => {
    const LOST = 'c'.repeat(40)
    const threads = [
      thread({ id: 1, resolved: true, oid: LOST }),
      thread({ id: 2, resolved: true }),
    ]
    const gh = fakeGh(
      { 7: { reviews: [review(100)], threads } },
      compare('@@ -12 +12 @@\n-a\n+b\n'),
    )
    const fetches: string[][] = []
    const git = async (args: string[]) => {
      if (args[2] === 'fetch') {
        fetches.push(args.slice(8))
        // What execFile rejects with when its timeout kills the child.
        throw Object.assign(new Error('Command failed: git fetch'), { killed: true })
      }
      throw new Error('missing')
    }
    const found = await collectOutcomes(OPTIONS, seeded(), io({ git }, gh))
    expect(found.rows.map((row) => row.outcome)).toEqual(['fixed', 'fixed'])
    // One batch for the first thread's commits; no retries, and none for the second thread.
    expect(fetches).toEqual([[LOST, HEAD]])
    expect(compares(gh)).toHaveLength(2)
  })
})

it('a compare cut off at the file limit cannot say the file is unchanged', async () => {
  const resolved = [thread({ id: 1, resolved: true })]
  const noClone = { findClone: async () => undefined }
  const many = Array.from({ length: COMPARE_FILE_CAP }, (_, index) => ({
    filename: `gen/${index}.ts`,
    patch: '@@ -1 +1 @@\n-a\n+b\n',
  }))
  const at = fakeGh({ 7: { reviews: [review(100)], threads: resolved } }, { files: many })
  const capped = await collectOutcomes(OPTIONS, seeded(), io(noClone, at))
  expect(capped.rows[0]?.outcome).toBe('resolved')
  expect(capped.problems.join('\n')).toContain('could not tell whether src/a.ts changed')
  const under = fakeGh(
    { 7: { reviews: [review(100)], threads: resolved } },
    { files: many.slice(1) },
  )
  const below = await collectOutcomes(OPTIONS, seeded(), io(noClone, under))
  expect(below.problems).toEqual([])
})
