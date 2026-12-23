import {
  createAppIdentityProvider,
  createInstallationTokenProvider,
  type AppAuthEnv,
  type TokenProvider,
} from './app-auth.mts'
import { apiUrl, assertNoStrandedApp, loadAppConfig } from './app-config.mts'
import { GH_TIMEOUT_MS } from './call-timeout.mts'
import { ghSpawnEnv } from './env.mts'
import { withRetry } from './retry.mts'
import { createCommandRunner, runGh, type ExecFileText, type RunTextCommand } from './exec.mts'

/** How `gh` calls authenticate: as the GitHub App, or with the local `gh` login. */
export type GhAuth = {
  mode: 'app' | 'gh'
  /** Where the App config came from (`env` or the App config file path); undefined under `gh`. */
  source?: string
  api?: { url: string; token: TokenProvider }
  /**
   * The login this auth posts reviews as when `gh` cannot report it: the App's `<slug>[bot]`
   * (rejects when the lookup fails), or undefined under a local `gh` login.
   */
  identity(): Promise<string | undefined>
  /** A `gh` runner for repositories of `owner` (and `repo`, when known). */
  runner(owner: string, repo?: string): RunTextCommand
  /**
   * Resolves when calls for `owner` (and `repo`) can authenticate; under App auth it rejects with
   * `AppNotInstalledError` when the App is not installed there. A no-op under a `gh` login.
   */
  checkInstallation(owner: string, repo?: string): Promise<void>
}

/** Runs `gh` with an App installation token in `GH_TOKEN` (which `gh` prefers over its login). */
export function appRunner(
  tokens: TokenProvider,
  owner: string,
  repo?: string,
  exec?: ExecFileText,
): RunTextCommand {
  return withRetry(async (args, signal) => {
    const token = signal ? await tokens(owner, repo, signal) : await tokens(owner, repo)
    const asApp = (env: NodeJS.ProcessEnv) => ({ ...ghSpawnEnv(env), GH_TOKEN: token })
    const run = createCommandRunner('gh', exec, asApp, GH_TIMEOUT_MS)
    return run(args, signal)
  })
}

export function githubWebHost(apiHost: string): string {
  return apiHost.replace(/^api\.(github\.com|[\w-]+\.ghe\.com)$/u, '$1')
}

/** Picks App auth when `CODE_REVIEWER_APP_ID` is configured, otherwise the local `gh` login. */
export function createGhAuth(
  env: AppAuthEnv = process.env,
  tokensFor: typeof createInstallationTokenProvider = createInstallationTokenProvider,
  identityFor: typeof createAppIdentityProvider = createAppIdentityProvider,
  exec?: ExecFileText,
): GhAuth {
  const config = loadAppConfig(env)
  if (config === undefined) {
    assertNoStrandedApp(env)
    const cliHost = env.GH_HOST?.toLowerCase()
    const url =
      !env.GITHUB_API_URL && cliHost && cliHost !== 'github.com'
        ? cliHost.endsWith('.ghe.com')
          ? 'https://api.' + cliHost
          : 'https://' + cliHost + '/api/v3'
        : apiUrl(env)
    const gh = createCommandRunner('gh', exec, ghSpawnEnv, 5000)
    return {
      mode: 'gh',
      api: {
        url,
        async token() {
          const { host } = new URL(url)
          const hostname = githubWebHost(host)
          return (await gh(['auth', 'token', '--hostname', hostname])).trim()
        },
      },
      identity: async () => undefined,
      runner: () => runGh,
      checkInstallation: async () => undefined,
    }
  }
  const tokens = tokensFor(config)
  return {
    mode: 'app',
    source: config.source,
    api: { url: config.apiUrl, token: tokens },
    identity: identityFor(config),
    runner: (owner, repo) => appRunner(tokens, owner, repo),
    checkInstallation: async (owner, repo) => {
      await tokens(owner, repo)
    },
  }
}

/** Splits `owner/name` for token lookup. */
export function splitRepo(repo: string): { owner: string; name: string } {
  const [owner = '', name = ''] = repo.split('/')
  return { owner, name }
}
