import { asRecord, asString } from '../tracker/json.mts'
import { compareOf, fromClone, patchOnce, type Note } from './clone-reads.mts'
import type { CommentData, OutcomesIo } from './types.mts'

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/u

/**
 * Whether a unified `patch` changes the old-side lines `start` to `end`: a deleted line in the
 * range, or a line inserted between two of its lines. Context lines (the compare API sends three
 * around each change) and insertions before or after the range change nothing in it.
 */
export function patchTouches(patch: string, start: number, end: number): boolean {
  // The old-side number of the next line of the current hunk; null outside a hunk.
  let line: number | null = null
  for (const text of patch.split('\n')) {
    const hunk = HUNK_RE.exec(text)
    if (hunk !== null) {
      // `-14,0` holds no old line: what it inserts goes after line 14.
      line = Number(hunk[1]) + (hunk[2] === '0' ? 1 : 0)
    } else if (line === null || text.startsWith('\\')) {
      // A file header, or "\ No newline at end of file".
    } else if (text.startsWith('-')) {
      if (line >= start && line <= end) return true
      line += 1
    } else if (text.startsWith('+')) {
      // Inserted between old lines `line - 1` and `line`.
      if (line > start && line <= end) return true
    } else if (text.startsWith('diff ')) {
      line = null
    } else {
      line += 1
    }
  }
  return false
}

/**
 * The most files GitHub's compare lists. A path absent from a list this long may be past the cap, so
 * its absence says nothing.
 */
export const COMPARE_FILE_CAP = 300

/**
 * The file's diff from where the head and the comment's commit meet to the head (`oid...head`), the
 * same comparison as the compare API's patch: a head that only rewound past the comment shows no
 * change. Its old side is numbered at the comment's commit when the head builds on it, where the
 * thread's lines are. (`git log -L` would read the lines at the head, where they may have moved.)
 * A file gone at the head may only have been renamed, which a one-path diff cannot see, so that
 * answer is left to the API. The API does not yet match a renamed file to its old path (#422).
 */
async function viaGit(io: OutcomesIo, clone: string, head: string, c: CommentData) {
  const path = c.path as string
  const args = [
    '-C',
    clone,
    // A path, not a pattern: `routes/[id].ts` must not match `routes/i.ts`, whatever
    // GIT_LITERAL_PATHSPECS says.
    '--literal-pathspecs',
    'diff',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--unified=0',
    '--inter-hunk-context=0',
    `${c.oid}...${head}`,
    '--',
    path,
  ]
  const patch = await io.git(args)
  if (/^\+\+\+ \/dev\/null$/mu.test(patch)) throw new Error(`${path} is gone at the head`)
  return patch
}

async function viaApi(io: OutcomesIo, repo: string, head: string, c: CommentData) {
  const text = await compareOf(io, repo, c.oid as string, head)
  const files = asRecord(JSON.parse(text)).files
  const list = (Array.isArray(files) ? files : []).map(asRecord)
  const file = list.find((f) => f.filename === c.path)
  if (file === undefined) {
    if (list.length < COMPARE_FILE_CAP) return false
    throw new Error(`the compare lists ${list.length} files, GitHub's limit, and not this one`)
  }
  if (c.endLine === null) return true
  return patchTouches(asString(file.patch) ?? '', c.startLine as number, c.endLine)
}

/**
 * Whether a commit after the comment's own changed the commented lines: from the local clone when
 * there is one, fetching the commits it lacks, else from the compare API. Rejects when neither can
 * say, including when the compare is cut off at GitHub's file limit before the commented file.
 */
export async function changedSince(
  io: OutcomesIo,
  repo: string,
  head: string,
  c: CommentData,
  note: Note,
): Promise<boolean> {
  const { oid, path } = c
  if (oid === null || path === null || head === '') return false
  const patch = await patchOnce(io, { repo, oid, head, path }, () =>
    fromClone(io, repo, [oid, head], note, (clone) => viaGit(io, clone, head, c)),
  )
  if (patch === undefined) return viaApi(io, repo, head, c)
  // A comment on the file as a whole has no lines: any change to the file counts.
  if (c.endLine === null) return patch.trim() !== ''
  return patchTouches(patch, c.startLine as number, c.endLine)
}

const SHA_RE = /\b[0-9a-f]{7,40}\b/giu
/** Commits a reply may cite before the rest are ignored, so one reply cannot cost unbounded calls. */
export const MAX_CITED = 5

/** The distinct commit-like hex words in `bodies`, lowercased: candidates only, checked against history. */
export function citedShas(bodies: readonly string[]): string[] {
  const found = bodies.flatMap((body) => body.match(SHA_RE) ?? []).map((sha) => sha.toLowerCase())
  return [...new Set(found)].slice(0, MAX_CITED)
}

async function citedViaGit(
  io: OutcomesIo,
  clone: string,
  head: string,
  c: CommentData,
  shas: string[],
) {
  const args = ['-C', clone, 'log', '--format=%H', `${c.oid}..${head}`, '--', c.path]
  const touched = (await io.git(args as string[])).split('\n').map((line) => line.trim())
  return shas.some((sha) => touched.some((hash) => hash !== '' && hash.startsWith(sha)))
}

async function citedViaApi(
  io: OutcomesIo,
  repo: string,
  head: string,
  c: CommentData,
  shas: string[],
) {
  const [owner = '', name = ''] = repo.split('/')
  const run = io.run(owner, name)
  const compared = asRecord(JSON.parse(await compareOf(io, repo, c.oid as string, head)))
  const commits = (Array.isArray(compared.commits) ? compared.commits : [])
    .map((commit) => asString(asRecord(commit).sha) ?? '')
    .filter((sha) => shas.some((cited) => sha.startsWith(cited)))
  for (const sha of commits) {
    const files = asRecord(JSON.parse(await run(['api', `repos/${repo}/commits/${sha}`]))).files
    const list = Array.isArray(files) ? files : []
    if (list.some((file) => asRecord(file).filename === c.path)) return true
  }
  return false
}

/**
 * Whether one of `bodies` (the replies on a thread) cites a commit that came after the comment's own
 * and changed the commented file. The citation is only a candidate: the commit must exist after the
 * comment and touch the file, which a reply cannot make true. Rejects when neither the clone nor the
 * compare API can say.
 */
export async function citedFixSince(
  io: OutcomesIo,
  repo: string,
  head: string,
  c: CommentData,
  bodies: readonly string[],
  note: Note,
): Promise<boolean> {
  const shas = citedShas(bodies)
  if (shas.length === 0 || c.oid === null || c.path === null || head === '') return false
  const local = await fromClone(io, repo, [c.oid, head], note, (clone) =>
    citedViaGit(io, clone, head, c, shas),
  )
  return local ?? citedViaApi(io, repo, head, c, shas)
}
