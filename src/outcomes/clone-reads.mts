import type { OutcomesIo } from './types.mts'

/** Hears a problem worth reporting that did not stop the answer, such as a failed fetch. */
export type Note = (problem: string) => void

/**
 * What one `outcomes` run has already asked. Each answer stays the same for the run, and a busy pull
 * request has dozens of threads on the same few commits.
 */
type Memo = {
  clones: Map<string, Promise<string | undefined>>
  /** `repo oid...head` to the compare response. */
  compare: Map<string, Promise<string>>
  /** `clone sha` to whether the clone has the commit, after one fetch if it lacked it. */
  present: Map<string, Promise<boolean>>
  /** Clones whose fetch ran out of time: their origin is not answering, so the API is asked. */
  stalled: Set<string>
  /** A moved repository's new name, lowercase, to the name it had: a clone's origin may still use it. */
  movedFrom: Map<string, string>
  /** `repo oid...head path` to the clone's patch of that file, or undefined when the clone cannot say. */
  patches: Map<string, Promise<string | undefined>>
}
const memos = new WeakMap<OutcomesIo, Memo>()

function memoOf(io: OutcomesIo): Memo {
  const found = memos.get(io)
  if (found !== undefined) return found
  const memo: Memo = {
    clones: new Map(),
    compare: new Map(),
    present: new Map(),
    stalled: new Set(),
    movedFrom: new Map(),
    patches: new Map(),
  }
  memos.set(io, memo)
  return memo
}

function once<T>(map: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  const found = map.get(key)
  if (found !== undefined) return found
  const loading = load()
  map.set(key, loading)
  return loading
}

/**
 * The clone's patch of `path` for `oid...head`, read (with its fetch and retry) at most once per run:
 * every thread on one file and commit pair checks its own lines against the same patch.
 */
export const patchOnce = (
  io: OutcomesIo,
  key: { repo: string; oid: string; head: string; path: string; left: boolean },
  load: () => Promise<string | undefined>,
) =>
  once(
    memoOf(io).patches,
    `${key.repo.toLowerCase()} ${key.oid}...${key.head} ${key.left ? 'left' : 'right'} ${key.path}`,
    load,
  )

/** Records that GitHub moved `from` to `to`, so a clone of `to` may be found under either name. */
export function noteMove(io: OutcomesIo, from: string, to: string): void {
  const memo = memoOf(io)
  memo.movedFrom.set(to.toLowerCase(), from)
  // A lookup under the new name before the move was known did not try the old one.
  memo.clones.delete(to.toLowerCase())
}

const cloneOf = (io: OutcomesIo, repo: string) =>
  once(memoOf(io).clones, repo.toLowerCase(), async () => {
    // GitHub redirects the old remote URL, so many clones of a moved repository keep it.
    const old = memoOf(io).movedFrom.get(repo.toLowerCase())
    return (await io.findClone(repo)) ?? (old === undefined ? undefined : io.findClone(old))
  })

/** The compare of `oid...head`, read from the API at most once per run. */
export const compareOf = (io: OutcomesIo, repo: string, oid: string, head: string) =>
  once(memoOf(io).compare, `${repo.toLowerCase()} ${oid}...${head}`, () => {
    const [owner = '', name = ''] = repo.split('/')
    return io.run(owner, name)(['api', `repos/${repo}/compare/${oid}...${head}`])
  })

async function hasCommit(io: OutcomesIo, clone: string, sha: string) {
  try {
    await io.git(['-C', clone, 'cat-file', '-e', `${sha}^{commit}`])
    return true
  } catch {
    return false
  }
}

async function fetched(io: OutcomesIo, clone: string, shas: string[]) {
  try {
    // By SHA only: no FETCH_HEAD a concurrent review may be reading, no tags, no submodule refs.
    await io.git([
      '-C',
      clone,
      'fetch',
      '--quiet',
      '--no-tags',
      '--no-write-fetch-head',
      '--recurse-submodules=no',
      'origin',
      ...shas,
    ])
    return undefined
  } catch (error) {
    // The runner killed git at its deadline. Another fetch would wait as long again.
    if (error instanceof Error && 'killed' in error && error.killed === true) {
      memoOf(io).stalled.add(clone)
    }
    return error instanceof Error ? error.message : String(error)
  }
}

/**
 * Fetches the commits of `shas` the clone lacks, in one call, and resolves to whether the clone now
 * has each one. A fetch fails whole when one commit is gone, so after a failed call each commit is
 * fetched alone: one lost commit does not mark the others missing. After a fetch into the clone
 * times out, the run fetches nothing more into it, so one stalled origin costs one timeout and the
 * sweep keeps time for the API.
 */
async function fetchLacking(io: OutcomesIo, clone: string, shas: string[], note: Note) {
  const held = await Promise.all(shas.map((sha) => hasCommit(io, clone, sha)))
  const has = new Map(shas.map((sha, index) => [sha, held[index] === true]))
  const lacking = shas.filter((sha) => !has.get(sha))
  const all = new Map(shas.map((sha) => [sha, true]))
  if (lacking.length === 0) return all
  const { stalled } = memoOf(io)
  if (stalled.has(clone)) return has
  const together = await fetched(io, clone, lacking)
  if (together === undefined) return all
  const alone: [string, string | undefined][] = []
  for (const sha of lacking) {
    const retry = lacking.length > 1 && !stalled.has(clone)
    alone.push([sha, retry ? await fetched(io, clone, [sha]) : together])
  }
  for (const [sha, failure] of alone) has.set(sha, failure === undefined)
  for (const [sha, failure] of alone.filter(([, failure]) => failure !== undefined)) {
    note(`could not fetch ${sha} into ${clone}, so the API was asked: ${failure}`)
  }
  return has
}

/**
 * Whether the clone has every one of `shas`. A pull request's earlier heads leave the clone after a
 * force-push, and GitHub still serves them by SHA. Each commit is checked and fetched once per run.
 */
async function ensureCommits(io: OutcomesIo, clone: string, shas: string[], note: Note) {
  const { present } = memoOf(io)
  const key = (sha: string) => `${clone} ${sha}`
  const unknown = [...new Set(shas)].filter((sha) => !present.has(key(sha)))
  if (unknown.length > 0) {
    const batch = fetchLacking(io, clone, unknown, note)
    for (const sha of unknown)
      present.set(
        key(sha),
        batch.then((has) => has.get(sha) === true),
      )
  }
  const held = await Promise.all(shas.map((sha) => present.get(key(sha)) as Promise<boolean>))
  return held.every(Boolean)
}

/**
 * Asks the clone with `local`. When that fails, the clone may lack one of `shas`: fetches them once
 * and asks again. Resolves to undefined when there is no clone or it still cannot say.
 */
export async function fromClone<T>(
  io: OutcomesIo,
  repo: string,
  shas: string[],
  note: Note,
  local: (clone: string) => Promise<T>,
): Promise<T | undefined> {
  const clone = await cloneOf(io, repo)
  if (clone === undefined) return undefined
  try {
    return await local(clone)
  } catch {
    // Most often a commit the clone lacks.
  }
  if (!(await ensureCommits(io, clone, shas, note))) return undefined
  try {
    return await local(clone)
  } catch {
    // Not a missing commit (a range git cannot follow, say): the API still knows.
    return undefined
  }
}
