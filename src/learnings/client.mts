import { createPromotion, type LearningsPromotion } from './promotion.mts'

/** Minimal `fetch` shape, injectable for tests. */
export type LearningsFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

/** What a search returns for one learning: no Markdown, which `get` reads. */
export type LearningSummary = {
  id: string
  title: string
  description: string
  paths: string[]
  branch: string | null
}

/** A learning read by id, with its Markdown. */
export type Learning = LearningSummary & { markdown: string }

/** A review's search: one repository and its changed paths, among learnings of the default branch. */
export type LearningsSearch = { repository: string; paths: readonly string[] }

export type LearningWrite = {
  repository: string
  branch: string
  paths: string[]
  title: string
  description: string
  markdown: string
  source: {
    harness: string
    model: string
    sessionId: string
    pr: number
    commit: string
    evidence: string
  }
}

export type LearningsClient = {
  write: (note: LearningWrite) => Promise<string>
  search(query: LearningsSearch): Promise<LearningSummary[]>
  get(id: string): Promise<Learning>
}

/** A client with both halves: reading and writing, and settling a pull request's branch notes. */
export type LearningsService = LearningsClient & LearningsPromotion

/** The service takes at most 500 paths in one search. */
export const MAX_SEARCH_PATHS = 500
/** Pages of 50 read per search; the read step's model filters what comes back. */
export const MAX_SEARCH_PAGES = 2
const PAGE_SIZE = 50
const TIMEOUT_MS = 20_000

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function summary(value: unknown): LearningSummary {
  if (
    !isObject(value) ||
    typeof value.id !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.description !== 'string' ||
    !Array.isArray(value.paths)
  )
    throw new Error('the learnings service returned a learning without id, title or description')
  return {
    id: value.id,
    title: value.title,
    description: value.description,
    paths: value.paths.filter((path): path is string => typeof path === 'string'),
    branch: typeof value.branch === 'string' ? value.branch : null,
  }
}

/** A path from the repository root, as the service reads it: `/src/a.ts`. */
const rooted = (path: string) => (path.startsWith('/') ? path : `/${path}`)

/**
 * A client for the agent-learnings HTTP API (`docs/api.md` of that service). Every failure throws
 * with the status and route, never the token.
 */
function createLearningsClient(
  config: { url: string; token: string },
  fetchJson: LearningsFetch = fetch as unknown as LearningsFetch,
): LearningsService {
  const headers = {
    Authorization: `Bearer ${config.token}`,
    'Content-Type': 'application/json',
  }
  async function call(method: string, route: string, body?: unknown): Promise<unknown> {
    const response = await fetchJson(`${config.url}${route}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok)
      throw new Error(
        `the learnings service answered ${method} ${route} with HTTP ${response.status}`,
      )
    return response.json()
  }
  return {
    ...createPromotion(call),
    async write(note) {
      const answer = await call('POST', '/v1/learnings', note)
      if (
        !isObject(answer) ||
        !isObject(answer.learning) ||
        typeof answer.learning.id !== 'string' ||
        !answer.learning.id
      )
        throw new Error('Missing saved learning id')
      return answer.learning.id
    },
    async search({ repository, paths }) {
      const filters = {
        repository,
        paths: [...new Set(paths.map(rooted))].slice(0, MAX_SEARCH_PATHS),
        branches: [null],
        limit: PAGE_SIZE,
        // A search returns candidates the model may discard; only a read by id counts as a use.
        countUsage: false,
      }
      const found: LearningSummary[] = []
      let cursor: string | null = null
      for (let page = 0; page < MAX_SEARCH_PAGES; page += 1) {
        const answer = await call('POST', '/v1/search', {
          ...filters,
          ...(cursor === null ? {} : { cursor }),
        })
        if (!isObject(answer) || !Array.isArray(answer.results))
          throw new Error('the learnings service returned a search without results')
        found.push(...answer.results.map(summary))
        cursor = typeof answer.nextCursor === 'string' ? answer.nextCursor : null
        if (cursor === null) break
      }
      return found
    },
    async get(id) {
      const answer = await call('GET', `/v1/learnings/${encodeURIComponent(id)}`)
      if (!isObject(answer) || typeof answer.markdown !== 'string')
        throw new Error(`the learnings service returned learning ${id} without its text`)
      return { ...summary(answer), markdown: answer.markdown }
    },
  }
}

/**
 * The client for a machine's `learnings` setting, or none when it is not set. A configured service
 * whose token variable is empty is a configuration problem: it throws before any work.
 */
export function configuredLearnings(
  config: { url: string; tokenEnv: string } | undefined,
  env: Readonly<Record<string, string | undefined>>,
  fetchJson?: LearningsFetch,
): LearningsService | undefined {
  if (config === undefined) return undefined
  const token = env[config.tokenEnv]
  if (token === undefined || token.trim() === '')
    throw new Error(
      `learnings: ${config.tokenEnv} is not set; set it to the learnings service token or remove the machine config's learnings key`,
    )
  return createLearningsClient({ url: config.url, token }, fetchJson)
}
