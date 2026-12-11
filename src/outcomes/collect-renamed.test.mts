import { describe, expect, it } from 'vitest'

import { collectOutcomes, type CollectOptions } from './collect.mts'
import { fakeGh, HEAD, io, OID, review, seeded, thread, TOUCHED } from './github-fake-io.mts'

const OPTIONS: CollectOptions = {
  repos: ['acme/widgets'],
  owner: undefined,
  pr: undefined,
  sinceDays: 30,
}
const resolved = [thread({ id: 1, resolved: true })]

async function run(
  over: Parameters<typeof io>[0],
  gh = fakeGh({ 7: { reviews: [review(100)], threads: resolved } }),
) {
  return { found: await collectOutcomes(OPTIONS, seeded(), io(over, gh)), gh }
}

describe('changed lines across a rename, a rebase or a rewind', () => {
  describe('a file renamed since the comment', () => {
    const deleted =
      'diff --git a/src/a.ts b/src/a.ts\ndeleted file mode 100644\n--- a/src/a.ts\n+++ /dev/null\n@@ -1,20 +0,0 @@\n' +
      '-x\n'.repeat(20)
    const renames = 'R090\0src/other.ts\0src/x.ts\0R095\0src/a.ts\0src/renamed.ts\0'
    const header =
      'diff --git a/src/a.ts b/src/renamed.ts\nrename from src/a.ts\nrename to src/renamed.ts\n'
    /** A clone where `src/a.ts` became `src/renamed.ts`, with `moved` as the diff across the rename. */
    const clone = (moved: string) => async (args: string[]) => {
      if (args.includes('--name-status')) return renames
      if (args.includes('-M')) return header + moved
      return args[2] === 'merge-base' ? OID : deleted
    }

    it('follows it in the clone and finds an edit to the commented lines', async () => {
      const { found, gh } = await run({ git: clone('@@ -13 +13 @@\n-a\n+b\n') })
      expect(found.rows[0]?.outcome).toBe('fixed')
      expect(gh.calls.some((args) => args[1]?.includes('/compare/'))).toBe(false)
    })

    it('counts a rename alone as no change, for a line or the whole file', async () => {
      expect((await run({ git: clone('') })).found.rows[0]?.outcome).toBe('resolved')
      const gh = fakeGh({
        7: { reviews: [review(100)], threads: [thread({ id: 1, resolved: true, line: null })] },
      })
      expect((await run({ git: clone('') }, gh)).found.rows[0]?.outcome).toBe('resolved')
    })

    it('follows a binary file, which has no +++ line: unchanged is no change, edited is one', async () => {
      const binary =
        'diff --git a/src/a.ts b/src/a.ts\ndeleted file mode 100644\nBinary files a/src/a.ts and /dev/null differ\n'
      const git = (moved: string) => async (args: string[]) => {
        if (args.includes('--name-status')) return renames
        if (args.includes('-M')) return header + moved
        return args[2] === 'merge-base' ? OID : binary
      }
      const whole = fakeGh({
        7: { reviews: [review(100)], threads: [thread({ id: 1, resolved: true, line: null })] },
      })
      expect((await run({ git: git('') }, whole)).found.rows[0]?.outcome).toBe('resolved')
      const edited = 'Binary files a/src/a.ts and b/src/renamed.ts differ\n'
      expect((await run({ git: git(edited) }, whole)).found.rows[0]?.outcome).toBe('fixed')
    })

    it('counts a file deleted with no rename as changed', async () => {
      const git = async (args: string[]) =>
        args.includes('--name-status') ? '' : args[2] === 'merge-base' ? OID : deleted
      expect((await run({ git })).found.rows[0]?.outcome).toBe('fixed')
    })

    it('finds it in the compare API by its old name', async () => {
      const renamed = (patch?: string) => ({
        files: [
          { filename: 'src/renamed.ts', status: 'renamed', previous_filename: 'src/a.ts', patch },
        ],
      })
      const outcome = async (patch: string | undefined, line?: null) => {
        const threads = [thread({ id: 1, resolved: true, ...(line === null ? { line } : {}) })]
        const gh = fakeGh({ 7: { reviews: [review(100)], threads } }, renamed(patch))
        return (await run({ findClone: async () => undefined }, gh)).found.rows[0]?.outcome
      }
      expect(await outcome('@@ -13 +13 @@\n-a\n+b\n')).toBe('fixed')
      expect(await outcome(undefined)).toBe('resolved')
      expect(await outcome(undefined, null)).toBe('resolved')
    })
  })

  it('reads a thread on deleted lines from where the commits meet, as the base numbers them', async () => {
    const calls: string[][] = []
    const left = { ...thread({ id: 1, resolved: true }), diffSide: 'LEFT' }
    const gh = fakeGh({ 7: { reviews: [review(100)], threads: [left] } })
    const git = async (args: string[]) => (calls.push(args), '@@ -13 +12,0 @@\n-a\n')
    expect((await run({ git }, gh)).found.rows[0]?.outcome).toBe('fixed')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.slice(-3)).toEqual([`${OID}...${HEAD}`, '--', 'src/a.ts'])
  })

  it('reads nothing changed when the head rewound behind the comment', async () => {
    const calls: string[][] = []
    const git = async (args: string[]) => (
      calls.push(args),
      args[2] === 'merge-base' ? HEAD : TOUCHED
    )
    expect((await run({ git })).found.rows[0]?.outcome).toBe('resolved')
    expect(calls).toHaveLength(1)
  })

  it('numbers the lines at the comment even when a rebase moved the fork point', async () => {
    const calls: string[][] = []
    const fork = 'e'.repeat(40)
    const git = async (args: string[]) => (
      calls.push(args),
      args[2] === 'merge-base' ? fork : TOUCHED
    )
    expect((await run({ git })).found.rows[0]?.outcome).toBe('fixed')
    expect(calls[1]?.slice(-4)).toEqual([OID, HEAD, '--', 'src/a.ts'])
  })
})
