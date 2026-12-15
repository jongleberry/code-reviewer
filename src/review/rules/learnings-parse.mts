import { isRecord, unknownKeys } from './settings-parse.mts'

/** The environment variable that holds the learnings service's bearer token by default. */
export const DEFAULT_LEARNINGS_TOKEN_ENV = 'AGENT_LEARNINGS_TOKEN'

/**
 * The `learnings` key: the agent-learnings service a review reads from. Absent means no learnings
 * are read. The token is never in a config file: `tokenEnv` names the variable that holds it.
 */
export type LearningsConfig = { url: string; tokenEnv: string; write?: boolean }

const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/u

/** An `https://` URL, or plain `http://` to the loopback host, where the bearer token stays local. */
function serviceUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return undefined
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return undefined
  // A bare `?` or `#` parses to an empty query or fragment and would still swallow the API route.
  if (/[?#]/u.test(value) || url.username !== '' || url.password !== '') return undefined
  return value.replace(/\/+$/u, '')
}

/** The `learnings` key; a problem with it stops every review of the repository before any work. */
export function parseLearnings(
  raw: unknown,
  where: string,
  problems: string[],
): LearningsConfig | undefined {
  if (raw === undefined) return undefined
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object`)
    return undefined
  }
  const found = unknownKeys(raw, ['url', 'tokenEnv', 'write'], where)
  if (raw.write !== undefined && typeof raw.write !== 'boolean')
    found.push(`${where}.write: must be a boolean`)
  const url = serviceUrl(raw.url)
  if (url === undefined)
    found.push(`${where}.url: must be an https:// URL, or http:// to 127.0.0.1 or localhost`)
  const tokenEnv = raw.tokenEnv ?? DEFAULT_LEARNINGS_TOKEN_ENV
  if (typeof tokenEnv !== 'string' || !ENV_NAME.test(tokenEnv))
    found.push(
      `${where}.tokenEnv: must be an environment variable name such as AGENT_LEARNINGS_TOKEN`,
    )
  if (found.length > 0 || url === undefined || typeof tokenEnv !== 'string') {
    problems.push(...found)
    return undefined
  }
  return { url, tokenEnv, ...(raw.write === true ? { write: true } : {}) }
}
