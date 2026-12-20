import { describe, expect, it, vi } from 'vitest'

vi.mock('./command-wait.mts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./command-wait.mts')>()),
  runWaitCommand: vi.fn(async () => 11),
}))
vi.mock('./command-dispatch.mts', () => ({ runDispatchCommand: vi.fn(async () => 10) }))

import { runReviewCommand, type ReviewDeps } from './command.mts'
import { runDispatchCommand } from './command-dispatch.mts'
import { runWaitCommand } from './command-wait.mts'

describe('runReviewCommand wait', () => {
  it('hands the parsed flags to the wait command', async () => {
    const deps = {} as ReviewDeps
    await expect(
      runReviewCommand(
        [
          'wait',
          '--owner',
          'acme,other',
          '--timeout',
          '2h',
          '--ignore-sender',
          'a[bot]',
          '--label',
          'x',
        ],
        deps,
      ),
    ).resolves.toBe(11)
    expect(runWaitCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        owner: 'acme,other',
        timeout: '2h',
        'ignore-sender': ['a[bot]'],
        label: ['x'],
      }),
      deps,
    )
  })

  it('hands the parsed flags to the dispatch command, which takes a comma list of owners', async () => {
    const deps = {} as ReviewDeps
    await expect(
      runReviewCommand(['dispatch', '--owner', 'acme,other', '--sweep'], deps),
    ).resolves.toBe(10)
    expect(runDispatchCommand).toHaveBeenCalledWith(
      expect.objectContaining({ owner: 'acme,other', sweep: true }),
      deps,
    )
  })
})
