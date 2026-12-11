import { RepositoryMovedError } from '../gh-cli/index.mts'
import { foldRows, readRows } from '../tracker/store.mts'
import type { TrackerIo, TrackerRow } from '../tracker/types.mts'
import {
  checkedKey,
  readChecked,
  readOrder,
  settled,
  type Checked,
  type CheckedMap,
} from './checked.mts'
import { classifyReview } from './classify.mts'
import { noteMove } from './clone-reads.mts'
import { fetchPull } from './fetch.mts'
import { findMisses } from './misses.mts'
import type { MissRow, OutcomeRow, OutcomesIo, PullData, ReviewData } from './types.mts'

export const DEFAULT_SINCE_DAYS = 30
/** Pull requests checked per run; the rest are reported as not checked. */
export const MAX_PULLS = 50
const DAY_MS = 86_400_000

export type CollectOptions = {
  repos: readonly string[]
  owner: string | undefined
  pr: number | undefined
  sinceDays: number
}

export type Collected = {
  rows: OutcomeRow[]
  misses: MissRow[]
  pulls: number
  /** Pull requests left for a later run by the cap; a run with any is not a complete one. */
  notChecked: number
  /**
   * Of those, the ones without a successful read this UTC day that covered all their reviews: a
   * sweep is complete when there are none.
   */
  behind: number
  /** Pull requests skipped as settled: merged or closed when last read, with no review posted since. */
  settled: number
  /** This run's reads, for `outcomes-checked.json`. */
  checked: CheckedMap
  /** Pull requests whose read failed (`repo#pr: reason`); the bounded-collection notices are not here. */
  unread: string[]
  /** `problems` less the pull requests that could not be read, which `unread` already names. */
  warnings: string[]
  problems: string[]
}

const postedAt = (row: TrackerRow) => row.postedAt ?? row.finishedAt ?? row.startedAt ?? ''

function wanted(row: TrackerRow, options: CollectOptions, cutoff: number): boolean {
  const repo = row.repo.toLowerCase()
  return (
    row.state === 'posted' &&
    row.reviewId !== null &&
    Date.parse(postedAt(row)) >= cutoff &&
    (options.repos.length === 0 || options.repos.some((name) => name.toLowerCase() === repo)) &&
    (options.owner === undefined || repo.startsWith(`${options.owner.toLowerCase()}/`)) &&
    (options.pr === undefined || row.pr === options.pr)
  )
}

const newest = (group: readonly TrackerRow[]) => group.map(postedAt).sort().at(-1) as string
const oldest = (group: readonly TrackerRow[]) => group.map(postedAt).sort()[0] as string

/** Whether `read` succeeded on the UTC day `today` and covered every review back to `from`. */
const readToday = (read: Checked | undefined, from: string, today: string) =>
  read !== undefined &&
  read.at >= today &&
  read.state !== 'UNREAD' &&
  read.from !== undefined &&
  read.from <= from
const keyOf = (group: readonly TrackerRow[]) => {
  const { repo, pr } = group[0] as TrackerRow
  return checkedKey(repo, pr)
}

/** Posted reviews of the window, grouped by pull request. */
function groupByPull(rows: readonly TrackerRow[]): TrackerRow[][] {
  const groups = new Map<string, TrackerRow[]>()
  for (const row of rows) {
    const key = checkedKey(row.repo, row.pr)
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  return [...groups.values()]
}

const fetchAs = (io: OutcomesIo, repo: string, pr: number) => {
  const [owner = '', name = ''] = repo.split('/')
  return fetchPull(io.run(owner, name), repo, pr)
}

/**
 * Reads a pull request under the name the tracker recorded or, when GitHub moved that repository,
 * under its new name. `moves` remembers each move for the rest of the run, and the move is noted
 * once in `problems`.
 */
async function readPull(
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

/**
 * Reads GitHub for every posted review in the tracker that matches, and classifies its findings. A
 * pull request settled at its last read is skipped; the rest are read in `readOrder`, at most
 * `MAX_PULLS` a run, so a backlog is reached over several runs instead of the same newest ones.
 */
export async function collectOutcomes(
  options: CollectOptions,
  tracker: TrackerIo,
  io: OutcomesIo,
): Promise<Collected> {
  const now = tracker.now()
  const cutoff = now.getTime() - options.sinceDays * DAY_MS
  const { rows: tracked, problems } = readRows(tracker)
  const last = readChecked(tracker)
  const all = groupByPull(foldRows(tracked).filter((row) => wanted(row, options, cutoff)))
  const open = all.filter(
    (group) => !settled(last.get(keyOf(group)), { oldest: oldest(group), newest: newest(group) }),
  )
  const groups = readOrder(open, (group) => last.get(keyOf(group)), newest)
  const checked: CheckedMap = new Map()
  const rows: OutcomeRow[] = []
  const misses: MissRow[] = []
  const unread: string[] = []
  const notRead = new Set<string>()
  const moves = new Map<string, string>()
  /** Pull requests whose threads were searched for misses, by the name GitHub resolves. */
  const searched = new Set<string>()
  for (const group of groups.slice(0, MAX_PULLS)) {
    const { repo, pr } = group[0] as TrackerRow
    const read = (state: string) =>
      checked.set(checkedKey(repo, pr), { at: now.toISOString(), state, from: oldest(group) })
    try {
      const { pull, source } = await readPull(io, repo, pr, moves, problems)
      read(pull.state)
      if (pull.truncated) problems.push(`${repo}#${pr} has more reviews or threads than were read.`)
      const ctx = { repo, source, pr, pull, io, now: now.toISOString(), problems }
      const mine: ReviewData[] = []
      for (const entry of group) {
        const review = pull.reviews.find((candidate) => candidate.id === entry.reviewId)
        if (review === undefined) {
          problems.push(`${repo}#${pr}: review ${entry.reviewId} is no longer on the pull request.`)
          continue
        }
        mine.push(review)
        const found = await classifyReview(ctx, review)
        rows.push(...found.map((found) => ({ ...found, head: entry.head })))
      }
      // Reviews recorded under a moved repository's old and new names are two groups of one pull
      // request: its threads are searched once.
      const resolved = checkedKey(source, pr)
      if (!searched.has(resolved)) {
        searched.add(resolved)
        misses.push(...(await findMisses(ctx, mine)))
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      const line = `${repo}#${pr} was not checked: ${reason}`
      problems.push(line)
      notRead.add(line)
      unread.push(`${repo}#${pr}: ${reason}`)
      // A failed read goes to the back too, so pull requests that cannot be read do not fill every run.
      read('UNREAD')
    }
  }
  return {
    rows,
    misses,
    pulls: Math.min(groups.length, MAX_PULLS),
    notChecked: Math.max(groups.length - MAX_PULLS, 0),
    behind: groups.slice(MAX_PULLS).filter((group) => {
      const read = last.get(keyOf(group))
      return !readToday(read, oldest(group), now.toISOString().slice(0, 10))
    }).length,
    settled: all.length - open.length,
    checked,
    unread,
    problems,
    warnings: problems.filter((problem) => !notRead.has(problem)),
  }
}
