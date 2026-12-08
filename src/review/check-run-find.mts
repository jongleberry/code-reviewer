import type { RunTextCommand } from '../gh-cli/index.mts'

type Lookup = {
  run: RunTextCommand
  repo: string
  appLogin?: () => Promise<string | undefined>
}

/** A check run this App wrote, as GitHub holds it. */
export type FoundCheckRun = {
  id: number
  url: string
  status: string
  conclusion: string | null
  title: string | null
  summary: string | null
  detailsUrl: string | null
}

/**
 * Every check run of this name at `sha` that this App wrote, newest first. A failed lookup throws,
 * and so does an unknown App login (another App's run could not be told from ours).
 */
export async function listCheckRuns(
  input: Lookup,
  name: string,
  sha: string,
): Promise<FoundCheckRun[]> {
  const login = await input.appLogin?.()
  if (login === undefined) {
    throw new Error("the App login is unknown, so its check run cannot be told from another App's")
  }
  const slug = login.replace(/\[bot\]$/u, '')
  const out = await input.run([
    'api',
    `repos/${input.repo}/commits/${sha}/check-runs?check_name=${encodeURIComponent(name)}&per_page=100`,
    '-q',
    '.check_runs[] | {id, slug: .app.slug, url: .html_url, status, conclusion, title: .output.title, summary: .output.summary, detailsUrl: .details_url} | @json',
  ])
  return out
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as FoundCheckRun & { slug: string })
    .filter((run) => run.slug === slug)
    .sort((a, b) => b.id - a.id)
}

/**
 * The newest check run of this name at `sha` that this App wrote, so a later process (`post` after
 * a held `run`) completes the run `claim` opened instead of adding a second one. For a write, a
 * failed lookup is the same as none: a new run is better than losing the verdict. A read that
 * decides something uses `listCheckRuns`, which fails closed.
 */
export async function findCheckRun(
  input: Lookup,
  name: string,
  sha: string,
): Promise<FoundCheckRun | undefined> {
  try {
    return (await listCheckRuns(input, name, sha))[0]
  } catch {
    return undefined
  }
}
