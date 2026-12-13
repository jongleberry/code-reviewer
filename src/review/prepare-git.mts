import type { RunTextCommand } from '../gh-cli/index.mts'

const MAX_HISTORY_PATHS = 50

/** The merge base of two commits in `tree`: the old side of the pull request's diff. */
export async function mergeBaseIn(
  git: RunTextCommand,
  tree: string,
  a: string,
  b: string,
): Promise<string> {
  return (await git(['-C', tree, 'merge-base', a, b])).trim()
}

/** A file's text at `sha` in `tree`; undefined when it does not exist there. */
export async function fileAt(
  git: RunTextCommand,
  tree: string,
  sha: string,
  path: string,
): Promise<string | undefined> {
  try {
    return await git(['-C', tree, 'show', `${sha}:${path}`])
  } catch {
    return undefined
  }
}

/** `git grep` in `tree`; resolves `''` when nothing matched (exit 1) and rejects on any other failure. */
export async function docGrep(git: RunTextCommand, tree: string, args: string[]): Promise<string> {
  try {
    return await git(['-C', tree, ...args])
  } catch (error) {
    if ((error as { code?: unknown }).code === 1) return ''
    throw error
  }
}

/** Commit subjects touching `paths` in the year before `base`; `undefined` when the base is unknown. */
export async function commitSubjects(
  git: RunTextCommand,
  tree: string,
  base: string,
  paths: readonly string[],
): Promise<string[] | undefined> {
  try {
    const out = await git([
      '-C',
      tree,
      'log',
      '--since=12.months',
      '--format=%s',
      base,
      '--',
      ...paths.slice(0, MAX_HISTORY_PATHS),
    ])
    return out.split('\n').filter((line) => line.trim().length > 0)
  } catch {
    // The base commit is not in the checkout: history is unknown, not a failure.
    return undefined
  }
}

/** The messages of up to 100 non-merge commits in `baseSha..headSha`, newest first. */
export async function commitMessagesIn(
  git: RunTextCommand,
  tree: string,
  baseSha: string,
  headSha: string,
): Promise<string[]> {
  const out = await git([
    '-C',
    tree,
    'log',
    '--no-merges',
    '--max-count=100',
    '--format=%B%x00',
    `${baseSha}..${headSha}`,
  ])
  return out.split('\0').filter((message) => message.trim() !== '')
}

/** Only a confirmed missing file reads as absent. Other failures propagate to the caller. */
export async function headFile(
  git: RunTextCommand,
  run: RunTextCommand,
  repo: string,
  tree: string | undefined,
  sha: string,
  path: string,
): Promise<string | undefined> {
  if (tree !== undefined) {
    const found = await git(['-C', tree, 'ls-tree', '--name-only', sha, '--', ':(literal)' + path])
    if (!found) return undefined
    return git(['-C', tree, 'show', sha + ':' + path])
  }
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  try {
    const response = await run([
      'api',
      '--include',
      '-H',
      'Accept: application/vnd.github.raw+json',
      `repos/${repo}/contents/${encoded}?ref=${sha}`,
    ])
    return response.replace(/^[\s\S]*?\r?\n\r?\n/u, '')
  } catch (error) {
    if (
      error instanceof Error &&
      'stdout' in error &&
      typeof error.stdout === 'string' &&
      /^HTTP\/[\d.]+ 404\b/u.test(error.stdout)
    )
      return undefined
    throw error
  }
}

/** Resolve the old side once, only when a dependency has a head pin. */
export function mergeBaseReader(
  git: RunTextCommand,
  run: RunTextCommand,
  repo: string,
  tree: string | undefined,
  base: string,
  head: string,
) {
  const locate = async () => {
    if (tree !== undefined) {
      try {
        return { tree, sha: await mergeBaseIn(git, tree, base, head) }
      } catch {
        // A shallow checkout may lack the common ancestor and its lockfiles.
      }
    }
    const sha = await run([
      'api',
      `repos/${repo}/compare/${base}...${head}`,
      '--jq',
      '.merge_base_commit.sha',
    ])
    return { tree: undefined, sha: sha.trim() }
  }
  let fork: ReturnType<typeof locate> | undefined
  return async (path: string) => {
    fork ??= locate()
    const source = await fork
    return headFile(git, run, repo, source.tree, source.sha, path)
  }
}
