import { vi } from 'vitest'
import { createGhPrepareIo } from '../prepare-io.mts'

export const target = { repo: 'o/r', pr: 7 }

export function setup(run = vi.fn(async (_args: readonly string[]) => '')) {
  const git = vi.fn(async (_args: readonly string[]) => '')
  return {
    run,
    git,
    io: createGhPrepareIo(target, run, git, async () => undefined, undefined, '/nowhere'),
  }
}
