import { classifyFailure, type RunTextCommand } from '../gh-cli/index.mts'
import type { PullTarget } from './target.mts'

export type ReleaseOwner = () => Promise<void>

// Adding an issue label is idempotent. Creating a repository label of the same
// name twice is not. Never attach this temporary marker to the pull request.
export async function reserveReplies(
  target: PullTarget,
  run: RunTextCommand,
): Promise<ReleaseOwner | undefined> {
  const labels = `repos/${target.repo}/labels`
  const name = `code-reviewer:replies:${target.pr}`
  let id: string
  try {
    id = (
      await run([
        'api',
        '--method',
        'POST',
        labels,
        '-f',
        `name=${name}`,
        '-f',
        'color=ededed',
        '-q',
        '.node_id',
      ])
    ).trim()
  } catch (error) {
    // Validation failures also return 422. Only an existing marker means contention.
    if (classifyFailure(error).reason !== 'HTTP 422') throw error
    const existing = await run(['api', `${labels}/${encodeURIComponent(name)}`, '-q', '.name'])
    if (existing.trim() !== name) throw error
    return undefined
  }
  if (!id || id === 'null') throw new Error(`GitHub returned no label ID for ${name}`)
  // Delete by immutable ID so a delayed delete cannot remove a successor's marker.
  return async () => {
    await run([
      'api',
      'graphql',
      '-f',
      'query=mutation($id: ID!) { deleteLabel(input: {id: $id}) { clientMutationId } }',
      '-f',
      `id=${id}`,
    ])
  }
}
