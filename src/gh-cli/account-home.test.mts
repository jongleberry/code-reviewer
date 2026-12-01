import { beforeEach, describe, expect, it, vi } from 'vitest'

const userInfo = vi.hoisted(() => vi.fn())
vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  userInfo,
}))

import { accountConfigHome } from './account-home.mts'

beforeEach(() => userInfo.mockReset())

describe('accountConfigHome', () => {
  it('is the config home under the account home that the system reports, not under HOME', () => {
    vi.stubEnv('HOME', '/elsewhere')
    userInfo.mockReturnValue({ homedir: '/home/acct' })
    expect(accountConfigHome()).toBe('/home/acct/.config/code-reviewer')
    vi.unstubAllEnvs()
  })

  it('is undefined when the system has no entry for the account', () => {
    userInfo.mockReturnValue(undefined)
    expect(accountConfigHome()).toBeUndefined()
  })
})
