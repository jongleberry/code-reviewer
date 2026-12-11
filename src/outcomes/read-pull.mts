import { RepositoryMovedError } from '../gh-cli/index.mts'
import { noteMove } from './clone-reads.mts'
import { fetchPull } from './fetch.mts'
import type { OutcomesIo, PullData } from './types.mts'

const fetchAs = (io: OutcomesIo, repo: string, pr: number) => {
  const [owner = '', name = ''] = repo.split('/')
  return fetchPull(io.run(owner, name), repo, pr)
}

/**
 * Reads a pull request under the name the tracker recorded or, when GitHub moved that repository,
 * under its new name. `moves` remembers each move for the rest of the run, and the move is noted
 * once in `problems`.
 */
export async function readPull(
  io: OutcomesIo,
  repo: string,
  pr: number,
  moves: Map<string, string>,
  problems: string[],
): Promise<{ pull: PullData; source: string }> {
  const known = moves.get(repo.toLowerCase())
  if (known !== undefined) return { pull: await fetchAs(io, known, pr), source: known }
  try {
    return { pull: await fetchAs(io, repo, pr), source: repo }
  } catch (error) {
    if (!(error instanceof RepositoryMovedError)) throw error
    moves.set(repo.toLowerCase(), error.movedTo)
    noteMove(io, repo, error.movedTo)
    problems.push(
      `${repo} was moved to ${error.movedTo}; its pull requests are read under the new name for the rest of this run.`,
    )
    return { pull: await fetchAs(io, error.movedTo, pr), source: error.movedTo }
  }
}
