import { describe, expect, it } from 'vitest'

import { AppAuthError } from './app-errors.mts'
import { assertNoStrandedApp, type AppConfigFs } from './app-config.mts'

const ACCOUNT = '/home/acct/.config/code-reviewer'
const ENV = { HOME: '/tmp/other' }

const fsWith = (...files: string[]): AppConfigFs => ({
  readText: (path) => (files.includes(path) ? '{}' : undefined),
  mode: () => 0o600,
})

describe('assertNoStrandedApp', () => {
  it('names the file and the directory it looked in when the account has an App config elsewhere', () => {
    const run = () => assertNoStrandedApp(ENV, fsWith(`${ACCOUNT}/app.yaml`), ACCOUNT)
    expect(run).toThrow(AppAuthError)
    expect(run).toThrow(`${ACCOUNT}/app.yaml`)
    expect(run).toThrow('/tmp/other/.config/code-reviewer')
  })

  it('passes when the account has no App config', () => {
    expect(() => assertNoStrandedApp(ENV, fsWith(), ACCOUNT)).not.toThrow()
  })

  it('passes when this process resolves the account config home itself', () => {
    const env = { XDG_CONFIG_HOME: '/home/acct/.config' }
    expect(() => assertNoStrandedApp(env, fsWith(`${ACCOUNT}/app.json`), ACCOUNT)).not.toThrow()
  })

  it('passes when the system reports no account home', () => {
    expect(() => assertNoStrandedApp(ENV, fsWith(`${ACCOUNT}/app.json`), undefined)).not.toThrow()
  })
})
