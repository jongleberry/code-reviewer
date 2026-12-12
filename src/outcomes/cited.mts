import { asRecord, asString } from '../tracker/json.mts'
import { renamedTo } from './changed.mts'
import { compareOf, fromClone, type Note } from './clone-reads.mts'
import type { CommentData, OutcomesIo } from './types.mts'

const SHA_RE = /\b[0-9a-f]{7,40}\b/giu
/** Commits a reply may cite before the rest are ignored, so one reply cannot cost unbounded calls. */
const MAX_CITED = 5

/** The distinct commit-like hex words in `bodies`, lowercased: candidates only, checked against history. */
function citedShas(bodies: readonly string[]): string[] {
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
  // A commit that edited the file under a later name counts too.
  const renamed = await renamedTo(io, clone, [c.oid as string, head], c.path as string)
  const paths = [c.path as string, ...(renamed === undefined ? [] : [renamed])]
  // Literal, so a path such as `app/[id]/page.tsx` is not read as a glob that matches other files.
  const args = ['-C', clone, '--literal-pathspecs', 'log', '--format=%H', `${c.oid}..${head}`]
  args.push('--', ...paths)
  const touched = (await io.git(args as string[])).split('\n').map((line) => line.trim())
  for (const hash of touched) {
    if (!shas.some((sha) => hash.startsWith(sha))) continue
    // Inspect the whole commit so a path filter cannot hide one side of a rename.
    // Only identical blobs count as renames. Similarity can score reordered lines as R100.
    const diff = [
      'diff-tree',
      '--no-commit-id',
      '--root',
      '--diff-merges=first-parent',
      '-M100%',
      '-r',
    ]
    const commitArgs = ['-C', clone, ...diff, '--name-status', '-z', hash]
    const fields = (await io.git(commitArgs)).split('\0').values()
    for (const status of fields) {
      if (status.startsWith('R')) fields.next() // Skip the old name.
      const name = fields.next().value
      if (status !== 'R100' && paths.some((path) => path === name)) return true
    }
  }
  return false
}

/** The new name of `path` in a compare API file list, when the range renamed it. */
function renamesOf(files: unknown, path: string): string[] {
  const list = Array.isArray(files) ? files.map(asRecord) : []
  const name = list.find((file) => file.previous_filename === path)?.filename
  return typeof name === 'string' ? [name] : []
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
  // A later edit of a renamed file lists only its new name, which the compare's rename entry gives.
  const names: unknown[] = [c.path, ...renamesOf(compared.files, c.path as string)]
  // A commit that only renamed the file changed nothing in it.
  const edits = (file: Record<string, unknown>) =>
    names.includes(file.filename) && !(file.status === 'renamed' && file.changes === 0)
  for (const sha of commits) {
    const files = asRecord(JSON.parse(await run(['api', `repos/${repo}/commits/${sha}`]))).files
    if ((Array.isArray(files) ? files : []).map(asRecord).some(edits)) return true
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
