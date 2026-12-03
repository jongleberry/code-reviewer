import { describe, expect, it } from 'vitest'

import { diffOr } from './diff-unavailable.mts'

async function reasonOf(local: Error, api: Error) {
  const error = await diffOr(
    () => Promise.reject(local),
    () => Promise.reject(api),
    new Set(),
  ).catch((caught: unknown) => caught)
  return (error as Error).message
}

describe('diffOr reasons', () => {
  it('names the stderr line of a failed command, not its argv', async () => {
    const message = await reasonOf(
      new Error('Command failed: git diff a b\nfatal: bad object b\nhint: more\n'),
      new Error('HTTP 502'),
    )
    expect(message).toBe(
      "The local diff failed (fatal: bad object b) and GitHub's diff failed (HTTP 502).",
    )
  })

  it('falls back to the header when the command printed nothing, and to a stock reason for an empty message', async () => {
    const message = await reasonOf(new Error('Command failed: git diff a b'), new Error(''))
    expect(message).toBe(
      "The local diff failed (Command failed: git diff a b) and GitHub's diff failed (no reason given).",
    )
  })
})
