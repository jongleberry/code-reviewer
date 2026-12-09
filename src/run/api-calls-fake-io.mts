import { generateKeyPairSync } from 'node:crypto'

import {
  createAppIdentityProvider,
  createInstallationTokenProvider,
  withRetry,
  type AppConfig,
  type FetchJson,
  type GhAuth,
  type RunTextCommand,
} from '../gh-cli/index.mts'
import { respond, type World } from './api-calls-world-fake-io.mts'

/** The pools GitHub bills: REST requests and GraphQL queries, each against a token's own quota. */
export type Pool = 'REST' | 'GraphQL' | 'App JWT'
export type Credential = 'installation token' | 'user token' | 'App JWT'
export type Call = { pool: Pool; credential: Credential; endpoint: string }

/** The host a replay runs as: the App by default; the `gh` login under `mode: 'gh'`. */
export type Replay = {
  world: World
  calls: Call[]
  auth: GhAuth
  /** Calls the App makes with its JWT to look itself up and mint tokens. */
  fetch: FetchJson
}

const APP_SLUG = 'reviewer'

function endpointOf(args: string[]): { pool: Pool; endpoint: string } {
  const [first, second] = args
  const generic = (path: string) =>
    path
      .replace(/^repos\/[^/]+\/[^/]+\//u, '')
      .replace(/\/\d+/gu, '/N')
      .replace(/[a-f0-9]{40}/gu, 'SHA')
      .replace(/\?.*$/u, '')
  if (first === 'pr') {
    return second === 'view'
      ? { pool: 'GraphQL', endpoint: `pr view --json ${args[args.indexOf('--json') + 1]}` }
      : { pool: 'REST', endpoint: `pr ${second}` }
  }
  if (second === 'graphql') {
    const query = args.find((arg) => arg.startsWith('query=')) ?? ''
    const kind = query.includes('viewer')
      ? 'viewer'
      : query.includes('reviewThreads')
        ? 'conversation'
        : 'search'
    return { pool: 'GraphQL', endpoint: `graphql ${kind}` }
  }
  const method = args.includes('--method') ? args[args.indexOf('--method') + 1] : 'GET'
  const path = args.find((arg, at) => at > 0 && !arg.startsWith('-') && arg.includes('/')) ?? ''
  return { pool: 'REST', endpoint: `${method} ${generic(path)}` }
}

/** What GitHub says of an App that exists and is installed everywhere. */
function appFetch(calls: Call[]): FetchJson {
  return async (url, init) => {
    const path = url.replace('https://api.github.com', '')
    calls.push({ pool: 'App JWT', credential: 'App JWT', endpoint: `${init.method} ${path}` })
    if (path === '/app') return { ok: true, status: 200, json: async () => ({ slug: APP_SLUG }) }
    if (path.endsWith('/installation'))
      return { ok: true, status: 200, json: async () => ({ id: 1 }) }
    return {
      ok: true,
      status: 201,
      json: async () => ({
        token: 'ghs_x',
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      }),
    }
  }
}

/** A machine's GitHub transport that records every call: the App's runner, or the `gh` login's. */
export function replay(world: World, mode: GhAuth['mode'] = 'app'): Replay {
  const calls: Call[] = []
  const credential = mode === 'app' ? 'installation token' : 'user token'
  const run: RunTextCommand = async (args) => {
    const { pool, endpoint } = endpointOf(args)
    calls.push({ pool, credential, endpoint })
    if (args[1] === 'graphql' && mode === 'app' && args.some((a) => a.includes('viewer'))) {
      throw new Error('gh: Resource not accessible by integration (HTTP 403)')
    }
    return respond(world, args)
  }
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const config: AppConfig = {
    appId: '1',
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    apiUrl: 'https://api.github.com',
    source: 'env',
  }
  const fetch = appFetch(calls)
  const tokens = createInstallationTokenProvider(config, fetch)
  const identity = createAppIdentityProvider(config, fetch)
  const runner = withRetry(run)
  const auth: GhAuth =
    mode === 'app'
      ? {
          mode,
          identity,
          runner: (owner, repo) =>
            withRetry(async (args) => {
              await tokens(owner, repo)
              return run(args)
            }),
          checkInstallation: async (owner, repo) => {
            await tokens(owner, repo)
          },
        }
      : {
          mode,
          identity: async () => undefined,
          runner: () => runner,
          checkInstallation: async () => undefined,
        }
  return { world, calls, auth, fetch }
}
