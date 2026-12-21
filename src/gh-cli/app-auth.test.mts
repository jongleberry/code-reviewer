import { createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

import {
  createAppIdentityProvider,
  createAppJwt,
  createInstallationTokenProvider,
  type AppConfig,
  type FetchJson,
} from './app-auth.mts'
import {
  AppAuthError,
  AppNotInstalledError,
  RepositoryMovedError,
  isAppConfigFailure,
  isTransientAppFailure,
} from './app-errors.mts'
import { MOVED_PROBE_MS } from './app-move.mts'
import { createRetrier } from './retry.mts'

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

const CONFIG: AppConfig = { appId: '123', privateKey, apiUrl: 'https://api.test', source: 'env' }

describe('createAppJwt', () => {
  it('signs a backdated ten-minute RS256 token', () => {
    const jwt = createAppJwt('123', privateKey, 1_000)
    const [header, payload, signature] = jwt.split('.') as [string, string, string]
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({
      alg: 'RS256',
      typ: 'JWT',
    })
    expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toEqual({
      iat: 940,
      exp: 1_540,
      iss: '123',
    })
    const verifier = createVerify('RSA-SHA256')
    verifier.update(`${header}.${payload}`)
    expect(verifier.verify(publicKey, Buffer.from(signature, 'base64url'))).toBe(true)
  })
})

type Reply = { ok?: boolean; status?: number; body?: unknown }

function fakeFetch(reply: (url: string, method: string) => Reply) {
  return vi.fn<FetchJson>(async (url, init) => {
    const { ok = true, status = 200, body = {} } = reply(url, init.method)
    return { ok, status, json: async () => body }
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

const expiry = (ms: number) => new Date(ms).toISOString()

describe('createInstallationTokenProvider', () => {
  const T0 = Date.parse('2026-01-01T00:00:00Z')

  it('looks up the installation by repository, mints, and sends a signed JWT', async () => {
    const fetchJson = fakeFetch((url) =>
      url.endsWith('/installation')
        ? { body: { id: 42 } }
        : { body: { token: 'tok', expires_at: expiry(T0 + 3_600_000) } },
    )
    const provider = createInstallationTokenProvider(CONFIG, fetchJson, () => T0)
    await expect(provider('o', 'r')).resolves.toBe('tok')
    expect(fetchJson.mock.calls.map(([url, init]) => `${init.method} ${url}`)).toEqual([
      'GET https://api.test/repos/o/r/installation',
      'POST https://api.test/app/installations/42/access_tokens',
    ])
    const auth = fetchJson.mock.calls[0]![1].headers.authorization as string
    expect(auth).toMatch(/^Bearer /u)
    const [h, p, s] = auth.slice(7).split('.') as [string, string, string]
    const verifier = createVerify('RSA-SHA256')
    verifier.update(`${h}.${p}`)
    expect(verifier.verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true)
  })

  it('looks up the organization installation when no repo is given, caching per owner', async () => {
    const fetchJson = fakeFetch((url) =>
      url.endsWith('/installation')
        ? { body: { id: 5 } }
        : { body: { token: 'org', expires_at: expiry(T0 + 3_600_000) } },
    )
    const provider = createInstallationTokenProvider(CONFIG, fetchJson, () => T0)
    await provider('acme')
    await provider('acme')
    await provider('acme', 'widgets')
    expect(fetchJson.mock.calls.map(([url]) => url)).toEqual([
      'https://api.test/orgs/acme/installation',
      'https://api.test/app/installations/5/access_tokens',
      'https://api.test/repos/acme/widgets/installation',
    ])
  })

  it('falls back to the user installation when the org endpoint 404s', async () => {
    const fetchJson = fakeFetch((url) => {
      if (url.includes('/orgs/')) return { ok: false, status: 404 }
      return url.endsWith('/installation')
        ? { body: { id: 9 } }
        : { body: { token: 'usr', expires_at: expiry(T0 + 3_600_000) } }
    })
    const provider = createInstallationTokenProvider(CONFIG, fetchJson, () => T0)
    await expect(provider('jane')).resolves.toBe('usr')
    expect(fetchJson.mock.calls.map(([url]) => url)).toEqual([
      'https://api.test/orgs/jane/installation',
      'https://api.test/users/jane/installation',
      'https://api.test/app/installations/9/access_tokens',
    ])
  })

  it('does not fall back on other org lookup failures or a second 404', async () => {
    const denied = fakeFetch(() => ({ ok: false, status: 403 }))
    await expect(createInstallationTokenProvider(CONFIG, denied, () => T0)('acme')).rejects.toThrow(
      'failed with 403',
    )
    expect(denied).toHaveBeenCalledOnce()
    const missing = fakeFetch(() => ({ ok: false, status: 404 }))
    await expect(
      createInstallationTokenProvider(CONFIG, missing, () => T0)('nobody'),
    ).rejects.toMatchObject({ name: 'AppNotInstalledError', owner: 'nobody', repo: undefined })
  })

  it('reports an owner without the App as not installed, keeping the 404 as the cause', async () => {
    const missing = fakeFetch(() => ({ ok: false, status: 404 }))
    const error = await createInstallationTokenProvider(
      CONFIG,
      missing,
      () => T0,
    )('nobody').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(AppNotInstalledError)
    expect(error).toBeInstanceOf(AppAuthError)
    expect(error).toMatchObject({ owner: 'nobody', status: 404 })
    expect((error as AppNotInstalledError).cause).toMatchObject({ status: 404 })
  })

  it('reports a repository the installation does not cover as not installed for that repository', async () => {
    const missing = fakeFetch(() => ({ ok: false, status: 404 }))
    const error = await createInstallationTokenProvider(
      CONFIG,
      missing,
      () => T0,
    )('acme', 'secret').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(AppNotInstalledError)
    expect(error).not.toBeInstanceOf(RepositoryMovedError)
    expect(error).toMatchObject({ owner: 'acme', repo: 'secret' })
    // The second call asks, with no credentials, whether the name moved.
    expect(missing.mock.calls.map(([url, init]) => [url, init.headers.authorization])).toEqual([
      ['https://api.test/repos/acme/secret/installation', expect.stringMatching(/^Bearer /u)],
      ['https://api.test/repos/acme/secret', undefined],
      [
        'https://api.test/app/installations?per_page=100&page=1',
        expect.stringMatching(/^Bearer /u),
      ],
    ])
  })

  describe('a repository GitHub moved to another name', () => {
    const lookup = (repoReply: () => Reply) =>
      createInstallationTokenProvider(
        CONFIG,
        fakeFetch((url) =>
          url.endsWith('/installation') ? { ok: false, status: 404 } : repoReply(),
        ),
        () => T0,
      )('jonathanong', 'no-mistakes').catch((caught: unknown) => caught)

    it('names the new repository instead of asking to install the App', async () => {
      const error = await lookup(() => ({ body: { full_name: 'jongleberry/no-mistakes' } }))
      expect(error).toBeInstanceOf(RepositoryMovedError)
      expect(error).toBeInstanceOf(AppNotInstalledError)
      expect(error).toMatchObject({ movedTo: 'jongleberry/no-mistakes', status: 404 })
      expect((error as Error).message).toContain(
        'jonathanong/no-mistakes was moved to jongleberry/no-mistakes',
      )
      expect((error as Error).message).not.toContain('Install it')
    })

    it.each([
      { scenario: 'public move', visible: undefined, probes: [undefined] },
      {
        scenario: 'private move',
        visible: 'Bearer second',
        probes: [undefined, 'Bearer first', 'Bearer second'],
      },
      {
        scenario: 'no access',
        visible: 'none',
        probes: [undefined, 'Bearer first', 'Bearer second'],
      },
      { scenario: 'timeout', visible: 'none', probes: [undefined, 'Bearer first'] },
    ])('$scenario', async ({ scenario, visible, probes }) => {
      vi.useFakeTimers()
      try {
        const seen: (string | undefined)[] = []
        let stalled: AbortSignal | undefined
        const fetchJson: FetchJson = async (url, { method, headers, signal }) => {
          const auth = headers.authorization
          const missing = { ok: false, status: 404, json: async () => ({}) }
          if (url.endsWith('/installation')) return missing
          if (url.endsWith('/repos/old/project')) {
            seen.push(auth)
            if (scenario === 'timeout' && auth === 'Bearer first') {
              stalled = signal
              return new Promise(() => undefined)
            }
            return auth === visible ? Response.json({ full_name: 'new/project' }) : missing
          }
          if (!auth?.startsWith('Bearer ey')) return missing
          if (method === 'GET' && url.includes('/app/installations?')) {
            return Response.json([{ id: 1 }, { id: 2 }])
          }
          if (method === 'POST' && url.endsWith('/access_tokens')) {
            return Response.json({
              token: url.endsWith('/1/access_tokens') ? 'first' : 'second',
              expires_at: expiry(T0 + 3_600_000),
            })
          }
          return missing
        }
        const pending = createInstallationTokenProvider(
          CONFIG,
          fetchJson,
          () => T0,
        )('old', 'project').catch((caught: unknown) => caught)
        await vi.advanceTimersByTimeAsync(MOVED_PROBE_MS)
        const error = await pending
        expect(seen).toEqual(probes)
        if (visible === 'none') {
          expect(error).toBeInstanceOf(AppNotInstalledError)
          expect(error).not.toBeInstanceOf(RepositoryMovedError)
        } else {
          expect(error).toBeInstanceOf(RepositoryMovedError)
          expect(error).toMatchObject({ movedTo: 'new/project' })
        }
        if (scenario === 'timeout') expect(stalled?.aborted).toBe(true)
      } finally {
        vi.useRealTimers()
      }
    })

    it('stops the move probe when the calling lookup expires', async () => {
      const controller = new AbortController()
      const fetchJson = fakeFetch((url) => {
        if (url.endsWith('/repos/old/project')) controller.abort()
        return { ok: false, status: 404 }
      })
      const provider = createInstallationTokenProvider(CONFIG, fetchJson, () => T0)
      await expect(provider('old', 'project', controller.signal)).rejects.toBeInstanceOf(
        AppNotInstalledError,
      )
      expect(fetchJson.mock.calls[1]?.[1].signal?.aborted).toBe(true)
      expect(fetchJson).toHaveBeenCalledTimes(2)
    })

    it('continues past an unavailable installation to a later page', async () => {
      const fetchJson = fakeFetch((url) => {
        if (url.endsWith('page=1')) return { body: [{ id: 1 }, ...Array(99).fill(null)] }
        if (url.endsWith('page=2')) return { body: [{ id: 2 }] }
        if (url.endsWith('/1/access_tokens')) return { ok: false, status: 403 }
        if (url.endsWith('/2/access_tokens'))
          return { body: { token: 'second', expires_at: expiry(T0 + 3_600_000) } }
        return { ok: false, status: 404 }
      })
      const provider = createInstallationTokenProvider(
        CONFIG,
        async (url, init) =>
          init.headers.authorization === 'Bearer second'
            ? Response.json({ full_name: 'new/project' })
            : fetchJson(url, init),
        () => T0,
      )
      await expect(provider('old', 'project')).rejects.toMatchObject({ movedTo: 'new/project' })
    })

    it('is plainly not installed when the name has not moved or the move cannot be read', async () => {
      for (const reply of [
        () => ({ body: { full_name: 'JonathanOng/No-Mistakes' } }),
        () => ({ body: {} }),
        () => ({ ok: false, status: 404 }),
        () => {
          throw new Error('network down')
        },
      ]) {
        const error = await lookup(reply)
        expect(error).toBeInstanceOf(AppNotInstalledError)
        expect(error).not.toBeInstanceOf(RepositoryMovedError)
      }
    })
  })

  it('looks up each repository on its own, so an uncovered one is not hidden by a covered one', async () => {
    const fetchJson = fakeFetch((url) =>
      url.endsWith('/repos/acme/other/installation')
        ? { ok: false, status: 404 }
        : url.endsWith('/installation')
          ? { body: { id: 7 } }
          : { body: { token: 't', expires_at: expiry(T0 + 3_600_000) } },
    )
    const provider = createInstallationTokenProvider(CONFIG, fetchJson, () => T0)
    await expect(provider('acme', 'covered')).resolves.toBe('t')
    await expect(provider('acme', 'covered')).resolves.toBe('t')
    await expect(provider('acme', 'other')).rejects.toBeInstanceOf(AppNotInstalledError)
  })

  it('turns an unusable private key into a configuration error naming the source', async () => {
    const provider = createInstallationTokenProvider(
      { ...CONFIG, privateKey: 'not a key' },
      fakeFetch(() => ({})),
      () => T0,
    )
    const error = await provider('acme').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(AppAuthError)
    expect(isAppConfigFailure(error)).toBe(true)
    expect((error as AppAuthError).cause).toBeInstanceOf(Error)
  })

  it('treats a 5xx or a network error as transient, not configuration', () => {
    expect(isAppConfigFailure(new AppAuthError('x', 503))).toBe(false)
    expect(isAppConfigFailure(new AppAuthError('x', 429))).toBe(false)
    expect(isAppConfigFailure(new TypeError('fetch failed'))).toBe(false)
    expect(isTransientAppFailure(new AppAuthError('x', 504))).toBe(true)
    expect(isTransientAppFailure(new AppAuthError('x', 429))).toBe(true)
    expect(isTransientAppFailure(new TypeError('fetch failed'))).toBe(true)
    expect(isTransientAppFailure(new AppAuthError('x', 401))).toBe(false)
    expect(isTransientAppFailure(new AppAuthError('no slug'))).toBe(false)
    expect(isTransientAppFailure(new Error('boom'))).toBe(false)
    expect(isAppConfigFailure(new AppAuthError('x', 403))).toBe(true)
    expect(isAppConfigFailure(new AppAuthError('no slug'))).toBe(true)
  })

  it('keeps other lookup failures as plain App errors', async () => {
    for (const status of [401, 403, 500]) {
      const failing = fakeFetch(() => ({ ok: false, status }))
      const error = await createInstallationTokenProvider(
        CONFIG,
        failing,
        () => T0,
        instantRetrier().retrier,
      )('acme', 'r').catch((caught: unknown) => caught)
      expect(error).not.toBeInstanceOf(AppNotInstalledError)
      expect(error).toMatchObject({ name: 'AppAuthError', status })
    }
  })

  it('uses a pinned installation without a lookup', async () => {
    const fetchJson = fakeFetch(() => ({
      body: { token: 'pin', expires_at: expiry(T0 + 3_600_000) },
    }))
    const provider = createInstallationTokenProvider(
      { ...CONFIG, installationId: '8' },
      fetchJson,
      () => T0,
    )
    await expect(provider('o', 'r')).resolves.toBe('pin')
    expect(fetchJson).toHaveBeenCalledOnce()
    expect(fetchJson.mock.calls[0]![0]).toBe('https://api.test/app/installations/8/access_tokens')
  })

  it('caches the token until five minutes before expiry, then re-mints', async () => {
    let now = T0
    let n = 0
    const fetchJson = fakeFetch(() => ({
      body: { token: `t${++n}`, expires_at: expiry(T0 + 3_600_000) },
    }))
    const provider = createInstallationTokenProvider(
      { ...CONFIG, installationId: '8' },
      fetchJson,
      () => now,
    )
    await expect(provider('o')).resolves.toBe('t1')
    now = T0 + 3_600_000 - 5 * 60_000 - 1
    await expect(provider('o')).resolves.toBe('t1')
    now = T0 + 3_600_000 - 5 * 60_000
    await expect(provider('o')).resolves.toBe('t2')
    expect(fetchJson).toHaveBeenCalledTimes(2)
  })

  it('defaults to the global fetch and clock', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ token: 'g', expires_at: expiry(Date.now() + 3_600_000) })),
      )
    const provider = createInstallationTokenProvider({ ...CONFIG, installationId: '1' })
    await expect(provider('o')).resolves.toBe('g')
    fetchSpy.mockRestore()
  })

  it('rejects non-ok responses with the status', async () => {
    const lookup = createInstallationTokenProvider(
      CONFIG,
      fakeFetch(() => ({ ok: false, status: 404 })),
      () => T0,
    )
    await expect(lookup('o', 'r')).rejects.toBeInstanceOf(AppNotInstalledError)
    const mint = createInstallationTokenProvider(
      { ...CONFIG, installationId: '8' },
      fakeFetch(() => ({ ok: false, status: 401 })),
      () => T0,
    )
    await expect(mint('o')).rejects.toBeInstanceOf(AppAuthError)
  })

  it('rejects a token response without a token', async () => {
    const provider = createInstallationTokenProvider(
      { ...CONFIG, installationId: '8' },
      fakeFetch(() => ({ body: { expires_at: expiry(T0) } })),
      () => T0,
    )
    await expect(provider('o')).rejects.toThrow('GitHub App token response had no token.')
    const noExpiry = createInstallationTokenProvider(
      { ...CONFIG, installationId: '8' },
      fakeFetch(() => ({ body: { token: 'x' } })),
      () => T0,
    )
    await expect(noExpiry('o')).rejects.toBeInstanceOf(AppAuthError)
  })
})

describe('createAppIdentityProvider', () => {
  const answer = (slug: unknown, ok = true): FetchJson =>
    vi.fn(async () => ({ ok, status: ok ? 200 : 401, json: async () => ({ slug }) }))

  it('looks the App up with its JWT and returns <slug>[bot], once per process', async () => {
    const fetchJson = answer('my-app')
    const identity = createAppIdentityProvider(CONFIG, fetchJson, () => 1_000_000)
    await expect(identity()).resolves.toBe('my-app[bot]')
    await expect(identity()).resolves.toBe('my-app[bot]')
    expect(fetchJson).toHaveBeenCalledOnce()
    const [url, init] = vi.mocked(fetchJson).mock.calls[0]!
    expect(url).toBe('https://api.test/app')
    expect(init.method).toBe('GET')
    const jwt = init.headers.authorization?.replace('Bearer ', '') ?? ''
    const [header, payload, signature] = jwt.split('.') as [string, string, string]
    const verifier = createVerify('RSA-SHA256').update(`${header}.${payload}`)
    expect(verifier.verify(publicKey, Buffer.from(signature, 'base64url'))).toBe(true)
  })

  it('rejects on a failed or slugless response and tries again next time', async () => {
    await expect(createAppIdentityProvider(CONFIG, answer('x', false))()).rejects.toMatchObject({
      status: 401,
    })
    await expect(createAppIdentityProvider(CONFIG, answer(''))()).rejects.toBeInstanceOf(
      AppAuthError,
    )
    const flaky = vi
      .fn<FetchJson>()
      .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ slug: 'a' }) })
    const identity = createAppIdentityProvider(CONFIG, flaky)
    await expect(identity()).rejects.toBeInstanceOf(AppAuthError)
    await expect(identity()).resolves.toBe('a[bot]')
  })

  it('defaults to the global fetch and the clock', () => {
    expect(createAppIdentityProvider(CONFIG)).toBeTypeOf('function')
  })
})
