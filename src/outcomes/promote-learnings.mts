import type { BranchNote, NoteSource } from '../learnings/promotion.mts'
import type { OutcomesIo } from './types.mts'

/** A pull request the sweep read as merged or closed, whose branch notes still need settling. */
export type EndedPull = {
  repo: string
  pr: number
  state: 'MERGED' | 'CLOSED'
  branch: string
  mergeCommit: string | null
  /** The pull request targets the default branch. */
  intoDefault: boolean
}

export type Promotion = {
  promoted: number
  archived: number
  /** `repo#pr` of each pull request left for the next sweep, with `problems` saying why. */
  failed: string[]
  problems: string[]
}

/** The reviewer's own note: saved for this pull request, with the evidence URL of one of its commits. */
export function isOwnNote(note: BranchNote, repo: string, pr: number): boolean {
  const evidence = `https://github.com/${repo}/pull/${pr}/commits/`.toLowerCase()
  return note.source.pr === pr && (note.source.evidence ?? '').toLowerCase().startsWith(evidence)
}

const SOURCE = { harness: 'code-reviewer', model: 'outcomes-sweep', sessionId: 'outcomes-sweep' }

/**
 * Settles the reviewer's own branch notes of each ended pull request: one merged into the default
 * branch is promoted in place, a closed one is archived, and one merged into another branch keeps
 * its notes on the branch. A failure leaves the pull request in `failed`, so the sweep reads it
 * again next time, and never stops the others.
 */
export async function settleBranchNotes(
  ended: readonly EndedPull[],
  io: Pick<OutcomesIo, 'learnings'>,
): Promise<Promotion> {
  const result: Promotion = { promoted: 0, archived: 0, failed: [], problems: [] }
  for (const pull of ended) {
    const label = `${pull.repo}#${pull.pr}`
    try {
      const service = io.learnings?.(pull.repo)
      if (service === undefined) continue
      // A stacked pull request merged into its parent's branch has not reached the default branch.
      if (pull.state === 'MERGED' && !pull.intoDefault) continue
      if (pull.state === 'MERGED' && pull.mergeCommit === null)
        throw new Error('GitHub reports no merge commit')
      const { notes, truncated } = await service.branchNotes(pull.repo, pull.branch)
      for (const note of notes.filter((n) => isOwnNote(n, pull.repo, pull.pr))) {
        if (pull.state === 'MERGED') {
          await service.promote(
            note,
            pull.mergeCommit as string,
            `Promoted after #${pull.pr} merged as ${pull.mergeCommit}`,
          )
          result.promoted += 1
        } else {
          const source: NoteSource = { ...SOURCE, pr: pull.pr }
          await service.archive(
            note,
            `#${pull.pr} closed unmerged: the change never reached the default branch`,
            source,
          )
          result.archived += 1
        }
      }
      if (truncated) throw new Error('more branch notes than one sweep settles; the rest follow')
    } catch (error) {
      result.failed.push(label)
      result.problems.push(
        `${label}: branch notes not settled, retried next sweep: ${(error as Error).message}`,
      )
    }
  }
  return result
}
