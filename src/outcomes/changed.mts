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

const DIFF = [
  'diff',
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--unified=0',
  '--inter-hunk-context=0',
]

/** The path `path` was renamed to over `range`, by git's rename detection. */
async function renamedTo(io: OutcomesIo, clone: string, range: string[], path: string) {
  const args = ['-C', clone, 'diff', '--no-color', '-M', '--diff-filter=R', '--name-status', '-z']
  const fields = (await io.git([...args, ...range])).split('\0')
  // `R<score>`, the old path, then the new path, for each rename.
  for (let index = 0; index + 2 < fields.length; index += 3)
    if (fields[index + 1] === path) return fields[index + 2]
  return undefined
}

/**
 * The file's diff from the comment's commit to the head, with its old side numbered at the
 * comment's commit, where the thread's lines are (`git log -L` would read them at the head, where
 * they may have moved). It is taken from the comment's commit itself, not from where the two meet:
 * after a rebase that meeting point is the old fork point. A head that rewound behind the comment
 * changed nothing since it. A thread on deleted lines is numbered in the base, so its diff runs
 * from where the two meet (`oid...head`), as before. A file gone at the head (git's `deleted file
 * mode`, which a binary or empty file has too) that git sees renamed is followed to its new path; a
 * rename alone, with no hunk and no binary change, changes nothing.
 */
async function viaGit(io: OutcomesIo, clone: string, head: string, c: CommentData) {
  const oid = c.oid as string
  const path = c.path as string
  let range = [`${oid}...${head}`]
  if (c.left !== true) {
    const fork = (await io.git(['-C', clone, 'merge-base', oid, head])).trim()
    if (fork === head) return ''
    range = [oid, head]
  }
  // Paths, not patterns: `routes/[id].ts` must not match `routes/i.ts`, whatever
  // GIT_LITERAL_PATHSPECS says.
  const diff = (paths: string[], ...more: string[]) =>
    io.git(['-C', clone, '--literal-pathspecs', ...DIFF, ...more, ...range, '--', ...paths])
  const patch = await diff([path])
  if (!/^deleted file mode /mu.test(patch)) return patch
  const renamed = await renamedTo(io, clone, range, path)
  if (renamed === undefined) return patch
  const moved = await diff([path, renamed], '-M')
  return /^(?:@@ |Binary files )/mu.test(moved) ? moved : ''
}

async function viaApi(io: OutcomesIo, repo: string, head: string, c: CommentData) {
  const text = await compareOf(io, repo, c.oid as string, head)
  const files = asRecord(JSON.parse(text)).files
  const list = (Array.isArray(files) ? files : []).map(asRecord)
  // A file renamed since the comment is listed under its new name.
  const file = list.find((f) => f.filename === c.path || f.previous_filename === c.path)
  if (file === undefined) {
    if (list.length < COMPARE_FILE_CAP) return false
    throw new Error(`the compare lists ${list.length} files, GitHub's limit, and not this one`)
  }
  const patch = asString(file.patch) ?? ''
  // A rename alone changes nothing; a binary change has no patch and still counts.
  if (c.endLine === null) return patch !== '' || file.status !== 'renamed'
  return patchTouches(patch, c.startLine as number, c.endLine)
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
  const patch = await patchOnce(io, { repo, oid, head, path, left: c.left === true }, () =>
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
