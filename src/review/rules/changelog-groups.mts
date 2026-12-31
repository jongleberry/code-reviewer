import { githubWebHost } from '../../gh-cli/index.mts'
import { QuotaExhausted, read } from './changelog-read.mts'
import type { Bump } from './bumps.mts'
import type { StageInput } from './stage.mts'

export const MAX_LOOKUPS = 30

export type Group = { repo: string; ranges: Bump[] }

async function repository(bump: Bump, related: StageInput['related'], host: string) {
  if (bump.action) return bump.name
  const metadata = await read(
    'https://registry.npmjs.org/' + encodeURIComponent(bump.name) + '/latest',
  )
  if (!metadata) return undefined
  const { repository } = JSON.parse(metadata) as { repository?: string | { url?: string } }
  const url = typeof repository === 'string' ? repository : repository?.url
  const match =
    /^(?:(?:(?:git\+)?(?:https?|ssh|git):\/\/(?:git@)?|git@)([\w.-]+)[/:]|github:)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/iu.exec(
      url ?? '',
    )
  const repo = match?.[2]
  if (!repo || (match[1]?.toLowerCase() ?? 'github.com') !== host) return undefined
  return related.find((item) => item.repo?.toLowerCase() === repo.toLowerCase())?.repo ?? repo
}

/** Whether a repository outside the allowlist is public, by one read with the credential. */
export async function isPublic(root: string, token: string): Promise<boolean> {
  const data = await read(root, false, token)
  const info = JSON.parse(data ?? 'null') as { private?: unknown; visibility?: unknown } | null
  return info?.private === false && (info.visibility === undefined || info.visibility === 'public')
}

export function describe(ranges: Bump[]) {
  return [...new Set(ranges.map((item) => item.name))]
    .map(
      (name) =>
        name +
        ' ' +
        ranges
          .filter((item) => item.name === name)
          .map((item) => item.old + ' → ' + item.next)
          .join(', '),
    )
    .join(' / ')
}

/** Groups bumps by GitHub repository, so one repository's packages share one fetch. */
export async function groupBumps(
  all: Bump[],
  input: StageInput,
  base: string,
  missing: string[],
): Promise<{ groups: Group[]; exceeded: boolean }> {
  const groups = new Map<string, Group>()
  const repos = new Map<string, string | undefined>()
  let exceeded = false
  let lookups = 0
  for (const bump of all) {
    const label = bump.name + ' ' + bump.old + ' → ' + bump.next
    try {
      if (!repos.has(bump.name)) {
        // Action bumps name their repository and make no npm request.
        if (!bump.action && lookups >= MAX_LOOKUPS) {
          exceeded = true
          continue
        }
        if (!bump.action) lookups++
        const { protocol, username, password, search, hash, hostname } = new URL(base)
        if (protocol !== 'https:' || username || password || search || hash)
          throw new Error('Invalid GitHub API URL')
        const repo = await repository(bump, input.related, githubWebHost(hostname))
        repos.set(bump.name, repo && /^[\w-][\w.-]*\/[\w-][\w.-]*$/u.test(repo) ? repo : undefined)
      }
      const repo = repos.get(bump.name)
      if (!repo) {
        missing.push(label + ': missing GitHub repository')
        continue
      }
      const group = groups.get(repo.toLowerCase()) ?? { repo, ranges: [] }
      group.ranges.push(bump)
      groups.set(repo.toLowerCase(), group)
    } catch (error) {
      repos.set(bump.name, undefined)
      missing.push(
        label +
          (error instanceof QuotaExhausted
            ? ': npm quota exhausted'
            : ': could not read dependency changelog'),
      )
    }
  }
  return { groups: [...groups.values()], exceeded }
}
