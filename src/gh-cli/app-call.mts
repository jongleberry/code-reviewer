import { createSign } from 'node:crypto'

import { AppAuthError } from './app-errors.mts'
import type { AppConfig } from './app-auth.mts'
import { RETRY_AFTER_CAP_MS, type Failure } from './failure.mts'
import { pauseForRetry, RETRY_POLICY, type Retrier } from './retry.mts'

/** Minimal `fetch` shape, injectable for tests. */
export type FetchJson = (
  url: string,
  init: { method: string; headers: Record<string, string>; signal?: AbortSignal },
) => Promise<{
  ok: boolean
  status: number
  headers?: { get(name: string): string | null }
  json(): Promise<unknown>
}>

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url')
}

/** Signs a ten-minute App JWT, backdated a minute for clock drift. */
export function createAppJwt(appId: string, privateKey: string, nowSeconds: number): string {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = base64url(
    JSON.stringify({ iat: nowSeconds - 60, exp: nowSeconds + 540, iss: appId }),
  )
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${payload}`)
  return `${header}.${payload}.${base64url(signer.sign(privateKey))}`
}

/** One App-JWT-authenticated GitHub request, shared by installation lookup, tokens, and identity. */
export async function callApp(
  config: AppConfig,
  fetchJson: FetchJson,
  now: () => number,
  method: string,
  path: string,
  signal: AbortSignal | undefined,
  retrier: Retrier,
): Promise<Record<string, unknown>> {
  let jwt: string
  try {
    jwt = createAppJwt(config.appId, config.privateKey, Math.floor(now() / 1000))
  } catch (error) {
    throw new AppAuthError(
      `GitHub App private key (${config.source}) could not sign a request: ${(error as Error).message}`,
      undefined,
      { cause: error },
    )
  }
  for (let attempt = 1; ; attempt += 1) {
    signal?.throwIfAborted()
    let response: Awaited<ReturnType<FetchJson>>
    try {
      response = await fetchJson(`${config.apiUrl}${path}`, {
        method,
        ...(signal && { signal }),
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${jwt}`,
          'x-github-api-version': '2022-11-28',
        },
      })
      // The body is read inside the retried block: a connection dropped mid-body is a network error.
      if (response.ok) return (await response.json()) as Record<string, unknown>
    } catch (error) {
      // A dropped or timed-out connection: retry, then surface the network error itself.
      signal?.throwIfAborted()
      if (attempt >= RETRY_POLICY.maxAttempts) throw error
      await pauseForRetry(
        retrier,
        { kind: 'transient', reason: 'network failure' },
        attempt,
        signal,
      )
      continue
    }
    const failure = transientStatus(response.status, response.headers?.get('retry-after'))
    if (failure === undefined || attempt >= RETRY_POLICY.maxAttempts) {
      throw new AppAuthError(
        `GitHub App request ${method} ${path} failed with ${response.status}.`,
        response.status,
      )
    }
    await pauseForRetry(retrier, failure, attempt, signal)
  }
}

const TRANSIENT_STATUSES = new Set([429, 500, 502, 503, 504])

/**
 * A transient status, with its `retry-after` (seconds) when one is sent. A wait over the cap is
 * not waited out: the call fails at once, as for a `gh` call.
 */
function transientStatus(
  status: number,
  retryAfter: string | null | undefined,
): Failure | undefined {
  if (!TRANSIENT_STATUSES.has(status)) return undefined
  const seconds = retryAfter == null ? Number.NaN : Number(retryAfter)
  if (!Number.isFinite(seconds) || seconds < 0) {
    return { kind: 'transient', reason: `HTTP ${status}` }
  }
  const retryAfterMs = seconds * 1000
  if (retryAfterMs > RETRY_AFTER_CAP_MS) return undefined
  return { kind: 'transient', reason: `HTTP ${status}`, retryAfterMs }
}
