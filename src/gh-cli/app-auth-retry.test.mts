import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

import {
  createAppIdentityProvider,
  createInstallationTokenProvider,
  type AppConfig,
  type FetchJson,
} from './app-auth.mts'
import { isAppConfigFailure, isTransientAppFailure } from './app-errors.mts'
import { createRetrier } from './retry.mts'

const { privateKey: PRIVATE_KEY } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

const CONFIG: AppConfig = {
  appId: '123',
  privateKey: PRIVATE_KEY,
  apiUrl: 'https://api.test',
  source: 'env',
}
const T0 = 1_000_000

function fakeFetch(reply: () => { status: number }) {
  return vi.fn<FetchJson>(async () => {
    const { status } = reply()
    return { ok: false, status, json: async () => ({}) }
  })
}

/** A retrier that records its waits instead of sleeping, with no jitter (random 0 = half a step). */
function instantRetrier() {
  const waits: number[] = []
  const retrier = createRetrier({
    sleep: async (ms) => {
      waits.push(ms)
    },
    random: () => 0,
  })
  return { retrier, waits }
}

describe('App requests retry transient failures', () => {
  it('retries a 504 and then succeeds', async () => {
    const { retrier, waits } = instantRetrier()
    const flaky = vi
      .fn<FetchJson>()
      .mockResolvedValueOnce({ ok: false, status: 504, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ slug: 'a' }) })
    await expect(createAppIdentityProvider(CONFIG, flaky, () => T0, retrier)()).resolves.toBe(
      'a[bot]',
    )
    expect(flaky).toHaveBeenCalledTimes(2)
    expect(waits).toEqual([500])
  })

  it('fails as a transient App error once the retries are spent', async () => {
    const { retrier, waits } = instantRetrier()
    const down = fakeFetch(() => ({ ok: false, status: 503 }))
    const error = await createAppIdentityProvider(CONFIG, down, () => T0, retrier)().catch(
      (caught: unknown) => caught,
    )
    expect(error).toMatchObject({ name: 'AppAuthError', status: 503 })
    expect(isAppConfigFailure(error)).toBe(false)
    expect(isTransientAppFailure(error)).toBe(true)
    expect(down).toHaveBeenCalledTimes(3)
    expect(waits).toEqual([500, 1000])
  })

  it('never retries a bad key, a refusal, or a missing App', async () => {
    for (const status of [401, 403, 404]) {
      const { retrier, waits } = instantRetrier()
      const refused = fakeFetch(() => ({ ok: false, status }))
      const error = await createAppIdentityProvider(CONFIG, refused, () => T0, retrier)().catch(
        (caught: unknown) => caught,
      )
      expect(isAppConfigFailure(error)).toBe(true)
      expect(refused).toHaveBeenCalledTimes(1)
      expect(waits).toEqual([])
    }
  })

  it('retries a network error, then surfaces it', async () => {
    const { retrier, waits } = instantRetrier()
    const dropped = vi.fn<FetchJson>().mockRejectedValue(new TypeError('fetch failed'))
    const error = await createAppIdentityProvider(CONFIG, dropped, () => T0, retrier)().catch(
      (caught: unknown) => caught,
    )
    expect(error).toBeInstanceOf(TypeError)
    expect(dropped).toHaveBeenCalledTimes(3)
    expect(waits).toHaveLength(2)
    const { retrier: again } = instantRetrier()
    const once = vi
      .fn<FetchJson>()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ slug: 'a' }) })
    await expect(createAppIdentityProvider(CONFIG, once, () => T0, again)()).resolves.toBe('a[bot]')
  })

  it('honors Retry-After, ignores a malformed one, and does not wait past the cap', async () => {
    const reply = (status: number, retryAfter: string | null) => ({
      ok: false,
      status,
      headers: { get: () => retryAfter },
      json: async () => ({}),
    })
    const ok = { ok: true, status: 200, json: async () => ({ slug: 'a' }) }
    const { retrier, waits } = instantRetrier()
    const limited = vi
      .fn<FetchJson>()
      .mockResolvedValueOnce(reply(429, '7'))
      .mockResolvedValueOnce(reply(503, 'soon'))
      .mockResolvedValueOnce(ok)
    await expect(createAppIdentityProvider(CONFIG, limited, () => T0, retrier)()).resolves.toBe(
      'a[bot]',
    )
    expect(waits).toEqual([7000, 1000])
    const slow = vi.fn<FetchJson>().mockResolvedValue(reply(429, '3600'))
    const capped = await createAppIdentityProvider(
      CONFIG,
      slow,
      () => T0,
      instantRetrier().retrier,
    )().catch((caught: unknown) => caught)
    expect(capped).toMatchObject({ status: 429 })
    expect(slow).toHaveBeenCalledTimes(1)
    const noHeader = vi
      .fn<FetchJson>()
      .mockResolvedValueOnce(reply(502, null))
      .mockResolvedValueOnce(ok)
    await expect(
      createAppIdentityProvider(CONFIG, noHeader, () => T0, instantRetrier().retrier)(),
    ).resolves.toBe('a[bot]')
  })

  it('retries when the connection drops while the body is read', async () => {
    const dropped = vi.fn<FetchJson>().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => {
        throw new TypeError('terminated')
      },
    })
    dropped.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ slug: 'a' }) })
    const { retrier } = instantRetrier()
    await expect(createAppIdentityProvider(CONFIG, dropped, () => T0, retrier)()).resolves.toBe(
      'a[bot]',
    )
    expect(dropped).toHaveBeenCalledTimes(2)
  })

  it('stops retrying when the call is aborted', async () => {
    const controller = new AbortController()
    const dropped = vi.fn<FetchJson>(async () => {
      controller.abort()
      throw new TypeError('fetch failed')
    })
    const provider = createInstallationTokenProvider(
      { ...CONFIG, installationId: '1' },
      dropped,
      () => T0,
      instantRetrier().retrier,
    )
    await expect(provider('acme', undefined, controller.signal)).rejects.toThrow()
    expect(dropped).toHaveBeenCalledTimes(1)
  })
})
