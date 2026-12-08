import { describe, expect, it, vi } from 'vitest'

import { describeCheck, postingFinished, readCheck, type CheckState } from './check-read.mts'

const SHA = 'a'.repeat(40)
const lines = (...rows: unknown[]) => rows.map((row) => JSON.stringify(row)).join('\n')

function input(mode: 'app' | 'gh', out: string | Error, trusted = ['me']) {
  const run = vi.fn(async (_args: readonly string[]) => {
    if (out instanceof Error) throw out
    return out
  })
  return {
    run,
    read: () =>
      readCheck({
        mode,
        run,
        repo: 'acme/widgets',
        name: 'Final Code Review',
        headSha: SHA,
        appLogin: async () => 'rev[bot]',
        trusted: async () => new Set(trusted),
      }),
  }
}

const runRow = (id: number, slug: string, status: string, conclusion: string | null) => ({
  id,
  slug,
  url: 'u',
  status,
  conclusion,
  title: null,
  summary: null,
  detailsUrl: null,
})

describe('readCheck under the App', () => {
  it('reads the newest of its own check runs and ignores another App with the same name', async () => {
    const { read } = input(
      'app',
      lines(
        runRow(1, 'rev', 'completed', 'cancelled'),
        runRow(3, 'other', 'completed', 'success'),
        runRow(2, 'rev', 'completed', 'success'),
      ),
    )
    await expect(read()).resolves.toEqual({ kind: 'completed', conclusion: 'success' })
  })

  it('reports an open run as in progress and no run as none', async () => {
    const open = input('app', lines(runRow(1, 'rev', 'in_progress', null)))
    await expect(open.read()).resolves.toEqual({ kind: 'in_progress' })
    await expect(input('app', '').read()).resolves.toEqual({ kind: 'none' })
  })

  it('describes a failure that is not an Error by its text', async () => {
    const run = vi.fn(async () => {
      throw 'plain text'
    })
    const read = readCheck({
      mode: 'app',
      run,
      repo: 'acme/widgets',
      name: 'Final Code Review',
      headSha: SHA,
      appLogin: async () => 'rev[bot]',
      trusted: async () => new Set(['me']),
    })
    await expect(read).resolves.toEqual({ kind: 'unreadable', reason: 'plain text' })
  })

  it('fails closed with the reason when the lookup errors', async () => {
    await expect(input('app', new Error('HTTP 502')).read()).resolves.toEqual({
      kind: 'unreadable',
      reason: 'HTTP 502',
    })
  })
})

describe('readCheck under the gh login', () => {
  it('reads the newest status written by a trusted login', async () => {
    const { read } = input(
      'gh',
      lines(
        { id: 5, state: 'pending', login: 'me' },
        { id: 9, state: 'success', login: 'intruder' },
        { id: 4, state: 'success', login: 'me' },
      ),
    )
    await expect(read()).resolves.toEqual({ kind: 'in_progress' })
  })

  it('does not trust a status only a foreign login wrote', async () => {
    const { read } = input('gh', lines({ id: 9, state: 'success', login: 'intruder' }))
    await expect(read()).resolves.toEqual({ kind: 'none' })
  })

  it('maps failure and error states and fails closed on an unknown one', async () => {
    const failure = input('gh', lines({ id: 1, state: 'failure', login: 'me' }))
    await expect(failure.read()).resolves.toEqual({ kind: 'completed', conclusion: 'failure' })
    const error = input('gh', lines({ id: 1, state: 'error', login: 'me' }))
    await expect(error.read()).resolves.toEqual({ kind: 'completed', conclusion: 'cancelled' })
    const odd = input('gh', lines({ id: 1, state: 'odd', login: 'me' }))
    await expect(odd.read()).resolves.toMatchObject({ kind: 'unreadable' })
  })

  it('is unreadable, without asking GitHub, when no reviewer identity is known', async () => {
    const { read, run } = input('gh', '', [])
    await expect(read()).resolves.toMatchObject({ kind: 'unreadable' })
    expect(run).not.toHaveBeenCalled()
  })
})

describe('postingFinished and describeCheck', () => {
  it.each<[CheckState, boolean]>([
    [{ kind: 'completed', conclusion: 'success' }, true],
    [{ kind: 'completed', conclusion: 'neutral' }, true],
    [{ kind: 'completed', conclusion: 'skipped' }, true],
    [{ kind: 'completed', conclusion: 'failure' }, true],
    [{ kind: 'completed', conclusion: 'cancelled' }, false],
    [{ kind: 'completed', conclusion: 'action_required' }, false],
    [{ kind: 'in_progress' }, false],
    [{ kind: 'none' }, false],
    [{ kind: 'unreadable', reason: 'x' }, false],
  ])('finished at %j is %s', (check, expected) => {
    expect(postingFinished(check)).toBe(expected)
  })

  it('describes each state in one word, with the reason when unreadable', () => {
    expect(describeCheck({ kind: 'none' })).toBe('none')
    expect(describeCheck({ kind: 'in_progress' })).toBe('in_progress')
    expect(describeCheck({ kind: 'completed', conclusion: 'success' })).toBe('success')
    expect(describeCheck({ kind: 'unreadable', reason: 'boom' })).toBe('unreadable: boom')
  })
})
