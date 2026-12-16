import { classifyFailure, type RunTextCommand } from '../gh-cli/index.mts'
import type { LabelIo } from './labels.mts'
import type { PullTarget } from './target.mts'

export type ReleaseOwner = () => Promise<void>

const description = 'Temporary code-reviewer reply claim'
const markerName = (target: PullTarget) => `code-reviewer:replies:${target.pr}`

export async function replyOwner(target: PullTarget, run: RunTextCommand) {
  const name = markerName(target)
  let id
  try {
    id = await run([
      'api',
      `repos/${target.repo}/labels/${encodeURIComponent(name)}`,
      '-q',
      `select(.description == "${description}") | .node_id`,
    ])
  } catch (error) {
    if (classifyFailure(error).reason === 'HTTP 404') return undefined
    throw error
  }
  return releaseMarker(run, name, id.trim())
}

// Adding an issue label is idempotent. Creating a repository label of the same
// name twice is not. Never attach this temporary marker to the pull request.
export async function reserveReplies(
  target: PullTarget,
  run: RunTextCommand,
  io: Pick<LabelIo, 'labels'>,
  blockers: readonly string[],
): Promise<ReleaseOwner | undefined> {
  const endpoint = `repos/${target.repo}/labels`
  const name = markerName(target)
  let id: string
  try {
    id = (
      await run([
        'api',
        '--method',
        'POST',
        endpoint,
        '-f',
        `name=${name}`,
        '-f',
        'color=ededed',
        '-f',
        `description=${description}`,
        '-q',
        '.node_id',
      ])
    ).trim()
  } catch (error) {
    // Validation failures also return 422. Only an existing marker means contention.
    if (classifyFailure(error).reason !== 'HTTP 422') throw error
    if (!(await replyOwner(target, run))) throw error
    return undefined
  }
  const release = releaseMarker(run, name, id)
  // A full review may have passed its owner lookup before we created the marker.
  let labels
  try {
    labels = await io.labels()
  } catch (error) {
    await release().catch(() => undefined)
    throw error
  }
  if (!blockers.some((label) => labels.includes(label))) return release
  await release()
  return undefined
}

function releaseMarker(run: RunTextCommand, name: string, id: string): ReleaseOwner {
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
