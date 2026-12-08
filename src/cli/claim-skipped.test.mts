import { describe, expect, it, vi } from 'vitest'

import { skipNotice } from '../review/skip.mts'
import { NO_CONFIGS } from '../review/rules/config.mts'
import { claimCommand } from './command-loop.mts'
import type { ReviewDeps } from './deps.mts'

const SHA = 'a'.repeat(40)
const TARGET = { repo: 'acme/widgets', pr: 4 }

function fakeDeps(head: string, statuses = [{ id: 7, state: 'success', login: 'bot' }]) {
  const labels = new Set(['final-review:requested'])
  const labelIo = {
    labels: vi.fn(async () => [...labels]),
    add: vi.fn(async (names: string[]) => {
      names.forEach((name) => labels.add(name))
    }),
    heldHead: vi.fn(async () => ({ head: undefined, placements: 0 })),
    labeledBy: vi.fn(async () => undefined),
    remove: vi.fn(async (name: string) => {
      labels.delete(name)
    }),
  }
  const deps = {
    authMode: () => 'gh' as const,
    authIdentity: async () => ({}),
    configs: () => NO_CONFIGS,
    targetConfig: async () => ({ config: undefined, problems: [] }),
    createLabelIo: () => labelIo,
    createIo: () => ({
      headSha: async () => head,
      descriptionHash: async () => 'd'.repeat(64),
      listReviews: async () => [{ body: skipNotice(SHA, 'lockfile only').body, author: 'bot' }],
      trustedAuthors: async () => new Set(['bot']),
    }),
    // The status lookup answers with the lines the API filter selects; every write answers empty.
    runner: () =>
      vi.fn(async (args: readonly string[]) =>
        args.some((arg) => arg.includes('/statuses'))
          ? statuses.map((status) => JSON.stringify(status)).join('\n')
          : '',
      ),
  } as unknown as ReviewDeps
  return { deps, labelIo }
}

describe('claim on a skipped head', () => {
  it('declines like any already-reviewed head and reports the skipped status', async () => {
    const { deps, labelIo } = fakeDeps(SHA)
    const outcome = await claimCommand({}, () => TARGET, deps)
    expect(outcome).toMatchObject({
      claimed: false,
      reason: 'head already reviewed',
      status: { verdict: 'Skipped', current: true, skipped: true },
    })
    expect(labelIo.add).not.toHaveBeenCalledWith(['final-review:in-progress'])
  })

  it('claims a skipped head whose check was never completed', async () => {
    const { deps } = fakeDeps(SHA, [{ id: 7, state: 'pending', login: 'bot' }])
    await expect(claimCommand({}, () => TARGET, deps)).resolves.toMatchObject({ claimed: true })
  })

  it('stops, without touching a label, when the check cannot be read', async () => {
    const { deps, labelIo } = fakeDeps(SHA)
    deps.runner = () => async () => {
      throw new Error('gh: Bad Gateway (HTTP 502)')
    }
    await expect(claimCommand({}, () => TARGET, deps)).rejects.toThrow(
      /could not read the check run.*502/u,
    )
    expect(labelIo.add).not.toHaveBeenCalled()
    expect(labelIo.remove).not.toHaveBeenCalled()
  })

  it('claims with --force', async () => {
    const { deps, labelIo } = fakeDeps(SHA)
    await expect(claimCommand({ force: true }, () => TARGET, deps)).resolves.toMatchObject({
      claimed: true,
    })
    expect(labelIo.add).toHaveBeenCalledWith(['final-review:in-progress'])
  })

  it('claims a new head after the skipped one', async () => {
    const { deps } = fakeDeps('b'.repeat(40))
    await expect(claimCommand({}, () => TARGET, deps)).resolves.toMatchObject({ claimed: true })
  })
})
