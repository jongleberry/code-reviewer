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
 * The newest check run of this name at `sha` that this App wrote, so a later process (`post` after
 * a held `run`) completes the run `claim` opened instead of adding a second one. A failed lookup
 * is the same as none, and so is an unknown App login (another App's run could not be patched):
 * a new run is better than losing the verdict.
 */
export async function findCheckRun(
  input: Lookup,
  name: string,
  sha: string,
): Promise<FoundCheckRun | undefined> {
  try {
    const login = await input.appLogin?.()
    if (login === undefined) return undefined
    const slug = login.replace(/\[bot\]$/u, '')
    const out = await input.run([
      'api',
      `repos/${input.repo}/commits/${sha}/check-runs?check_name=${encodeURIComponent(name)}&per_page=100`,
      '-q',
      '.check_runs[] | {id, slug: .app.slug, url: .html_url, status, conclusion, title: .output.title, summary: .output.summary, detailsUrl: .details_url} | @json',
    ])
    const found = out
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as FoundCheckRun & { slug: string })
      .filter((run) => run.slug === slug)
    return found.sort((a, b) => b.id - a.id)[0]
  } catch {
    return undefined
  }
}
