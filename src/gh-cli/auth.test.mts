import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const accountHome = vi.hoisted(() => vi.fn<() => string | undefined>(() => undefined))
vi.mock('./account-home.mts', () => ({ accountConfigHome: accountHome }))

import { appRunner, createGhAuth, splitRepo } from './auth.mts'
import { AppNotInstalledError } from './app-errors.mts'
import { runGh, type ExecFileText } from './exec.mts'

const NO_CONFIG = '/nonexistent/code-reviewer'
const KEY = '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----'

afterEach(() => {
  vi.unstubAllEnvs()
  accountHome.mockReset()
  accountHome.mockReturnValue(undefined)
})

describe('createGhAuth', () => {
  it('uses the local gh login without App credentials', async () => {
    const tokensFor = vi.fn()
    const auth = createGhAuth({ XDG_CONFIG_HOME: NO_CONFIG }, tokensFor)
    expect(auth.mode).toBe('gh')
    await expect(auth.identity()).resolves.toBeUndefined()
    expect(auth.runner('o', 'r')).toBe(runGh)
    expect(tokensFor).not.toHaveBeenCalled()
  })

  it('stops with a configuration error when the account has an App config this process cannot see', () => {
    const account = mkdtempSync(join(tmpdir(), 'auth-account-'))
    try {
      writeFileSync(join(account, 'app.json'), '{"appId":"1"}')
      accountHome.mockReturnValue(account)
      expect(() => createGhAuth({ XDG_CONFIG_HOME: NO_CONFIG })).toThrow(
        new RegExp(`${join(account, 'app.json')}.*${NO_CONFIG}/code-reviewer`),
      )
    } finally {
      rmSync(account, { recursive: true, force: true })
    }
  })

  it('uses App auth when configured', async () => {
    const tokens = vi.fn(async () => 'app-token')
    const tokensFor = vi.fn(() => tokens)
    const identityFor = vi.fn(() => async () => 'my-app[bot]')
    const auth = createGhAuth(
      { CODE_REVIEWER_APP_ID: '1', CODE_REVIEWER_APP_PRIVATE_KEY: KEY },
      tokensFor,
      identityFor,
    )
    expect(auth.mode).toBe('app')
    expect(auth.source).toBe('env')
    expect(identityFor).toHaveBeenCalledWith(expect.objectContaining({ appId: '1' }))
    await expect(auth.identity()).resolves.toBe('my-app[bot]')
    expect(tokensFor).toHaveBeenCalledWith(expect.objectContaining({ appId: '1' }))
    expect(auth.runner('o', 'r')).toBeTypeOf('function')
  })

  it('checks the installation through the token provider under App auth only', async () => {
    const notInstalled = new AppNotInstalledError('acme', undefined, undefined)
    const tokens = vi.fn(async (owner: string) => {
      if (owner === 'acme') throw notInstalled
      return 'tok'
    })
    const auth = createGhAuth(
      { CODE_REVIEWER_APP_ID: '1', CODE_REVIEWER_APP_PRIVATE_KEY: KEY },
      () => tokens,
      () => async () => 'my-app[bot]',
    )
    await expect(auth.checkInstallation('o', 'r')).resolves.toBeUndefined()
    expect(tokens).toHaveBeenCalledWith('o', 'r')
    await expect(auth.checkInstallation('acme')).rejects.toBe(notInstalled)
    const plain = createGhAuth({ XDG_CONFIG_HOME: NO_CONFIG })
    await expect(plain.checkInstallation('acme')).resolves.toBeUndefined()
  })

  it('defaults to process.env and the real token provider', () => {
    vi.stubEnv('XDG_CONFIG_HOME', NO_CONFIG)
    vi.stubEnv('CODE_REVIEWER_APP_ID', '')
    expect(createGhAuth().mode).toBe('gh')
    vi.stubEnv('CODE_REVIEWER_APP_ID', '5')
    vi.stubEnv('CODE_REVIEWER_APP_PRIVATE_KEY', KEY)
    expect(createGhAuth().mode).toBe('app')
  })
})

describe('appRunner', () => {
  it('runs gh with GH_TOKEN and without CLICOLOR_FORCE', async () => {
    vi.stubEnv('CLICOLOR_FORCE', '1')
    const tokens = vi.fn(async () => 'tok')
    const exec = vi.fn<ExecFileText>(async () => ({ stdout: 'out' }))
    await expect(appRunner(tokens, 'o', 'r', exec)(['api', 'x'])).resolves.toBe('out')
    expect(tokens).toHaveBeenCalledWith('o', 'r')
    const [command, args, options] = exec.mock.calls[0]!
    expect(command).toBe('gh')
    expect(args).toEqual(['api', 'x'])
    expect(options?.env.GH_TOKEN).toBe('tok')
    expect(options?.env).not.toHaveProperty('CLICOLOR_FORCE')
  })

  it('looks the token up per call', async () => {
    const tokens = vi.fn(async () => 't')
    const exec = vi.fn<ExecFileText>(async () => ({ stdout: '' }))
    const run = appRunner(tokens, 'o', undefined, exec)
    await run([])
    await run([])
    expect(tokens).toHaveBeenCalledTimes(2)
    expect(tokens).toHaveBeenCalledWith('o', undefined)
  })

  it('passes the caller signal to the token lookup and to gh', async () => {
    const tokens = vi.fn(async () => 't')
    const exec = vi.fn<ExecFileText>(async () => ({ stdout: '' }))
    const { signal } = new AbortController()
    await appRunner(tokens, 'o', 'r', exec)([], signal)
    expect(tokens).toHaveBeenCalledWith('o', 'r', signal)
    expect(exec.mock.calls[0]?.[2]?.signal).toBe(signal)
  })
})

describe('splitRepo', () => {
  it('splits owner and name, tolerating missing parts', () => {
    expect(splitRepo('acme/widgets')).toEqual({ owner: 'acme', name: 'widgets' })
    expect(splitRepo('acme')).toEqual({ owner: 'acme', name: '' })
    expect(splitRepo('')).toEqual({ owner: '', name: '' })
  })
})

it.each([
  [{}, 'https://api.github.com', 'github.com'],
  [{ GH_HOST: 'github.com' }, 'https://api.github.com', 'github.com'],
  [{ GH_HOST: 'fruit.ghe.com' }, 'https://api.fruit.ghe.com', 'fruit.ghe.com'],
  [{ GH_HOST: 'ghe.test' }, 'https://ghe.test/api/v3', 'ghe.test'],
  [
    { GH_HOST: 'other.test', GITHUB_API_URL: 'https://ghe.test/custom/' },
    'https://ghe.test/custom',
    'ghe.test',
  ],
] as const)('looks up the gh login for the API selected by %j', async (env, url, host) => {
  const exec = vi.fn(async () => ({ stdout: 'fixture-token\n' }))
  const { api } = createGhAuth({ XDG_CONFIG_HOME: NO_CONFIG, ...env }, undefined, undefined, exec)
  expect(api?.url).toBe(url)
  expect(await api?.token('o', 'r')).toBe('fixture-token')
  expect(exec).toHaveBeenCalledWith(
    'gh',
    ['auth', 'token', '--hostname', host],
    expect.objectContaining({ timeout: 5000 }),
  )
})
