import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { pathMentions } from '../review/replies/mentions.mts'
import type { JudgedCandidate, ReplyCandidate } from '../review/replies/candidates.mts'
import type { ReplyPlan } from '../review/replies/select.mts'

/** The most changed file names the judging call is shown. */
export const SINCE_FILES_MAX = 200
/** The most of the other files' diffs one candidate carries, in all. */
export const SINCE_OTHER_CHARS = 8000
/**
 * The most bytes of the judging prompt. The Claude harness passes the prompt as one argument, which
 * Linux limits to 131,072 bytes, so this stays well under.
 */
export const PROMPT_BYTES = 120_000
/** What the fixed instructions and the quoted rule take of `PROMPT_BYTES`; a test holds it. */
export const FIXED_PROMPT_BYTES = 8_000

type Git = (args: string[]) => Promise<string>
type Diffs = Array<{ path: string; diff: string }>

/** Every file changed from the reviewed commit to the head, by local git; empty when git cannot say. */
export async function changedSince(
  git: Git,
  tree: string,
  reviewed: string,
  head: string,
): Promise<string[]> {
  try {
    const names = await git(['-C', tree, 'diff', '--name-only', '-z', reviewed, head])
    return names.split('\0').filter(Boolean)
  } catch {
    return []
  }
}

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/**
 * The other changed files a finding or its replies name, with their diffs cut to fit one total
 * cap. A finding is often anchored on a test while its fix belongs in the code under test. A file
 * whose full path is named comes before one only its file name matches (a whole name, never part
 * of a longer one), so an unrelated file of the same name cannot use the budget first. The names
 * come from the whole finding comment, not the cut text the model reads.
 */
export async function otherDiffs(
  git: Git,
  tree: string,
  range: { reviewed: string; head: string },
  candidate: Pick<ReplyCandidate, 'path' | 'finding' | 'replies' | 'mentions'>,
  changed: readonly string[],
): Promise<Diffs> {
  const named = new Set([
    ...(candidate.mentions ?? []),
    ...candidate.replies.flatMap((reply) => reply.mentions ?? []),
    ...pathMentions(
      [candidate.finding, ...candidate.replies.map((reply) => reply.text)].join('\n'),
    ),
  ])
  const others = changed.filter((path) => path !== candidate.path)
  const full = others.filter((path) =>
    [...named].some((name) => name === path || name.endsWith(`/${path}`)),
  )
  const byName = others.filter(
    (path) => !full.includes(path) && [...named].some((name) => baseName(name) === baseName(path)),
  )
  const picked: Diffs = []
  let left = SINCE_OTHER_CHARS
  for (const path of [...full, ...byName]) {
    if (left <= 0) break
    try {
      const diff = (
        await git(['-C', tree, 'diff', '--no-color', range.reviewed, range.head, '--', path])
      ).trim()
      if (diff === '') continue
      picked.push({ path, diff: diff.length > left ? `${diff.slice(0, left)}\n[cut]` : diff })
      left -= diff.length
    } catch {
      // A diff git cannot read is left out; the file list still names it, while it is not cut.
    }
  }
  return picked
}

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value, null, 2))

/**
 * Keeps the data of the judging prompt (candidates and the changed-file list) inside
 * `PROMPT_BYTES - FIXED_PROMPT_BYTES`. It trims the other files' diffs first, last candidate first,
 * then the file list, then the longest remaining text (a thread's own diff, a finding, a reply), and says what it cut.
 */
export function fitSince(
  candidates: readonly JudgedCandidate[],
  files: readonly string[],
): { candidates: JudgedCandidate[]; files: string[]; cut: string[] } {
  const budget = PROMPT_BYTES - FIXED_PROMPT_BYTES
  // `mentions` served `otherDiffs` and is not shown to the call.
  const kept = candidates.map(
    ({ mentions: _mentions, ...candidate }: JudgedCandidate & { mentions?: string[] }) => ({
      ...candidate,
      replies: candidate.replies.map(({ mentions: _named, ...reply }) => reply),
    }),
  ) as JudgedCandidate[]
  let list = [...files]
  const cut: string[] = []
  const over = () => bytes(kept) + bytes(list) > budget
  const withDiffs = () =>
    kept.filter(
      (item): item is ReplyCandidate =>
        'sinceOtherDiffs' in item && item.sinceOtherDiffs?.length !== 0,
    )
  for (let last = withDiffs().at(-1); over() && last !== undefined; last = withDiffs().at(-1)) {
    last.sinceOtherDiffs = []
    cut.push(`the other files' diffs for thread ${last.thread}`)
  }
  if (over() && list.length > 0) {
    while (over() && list.length > 0) list = list.slice(0, Math.floor(list.length / 2))
    cut.push(`the changed-file list, to ${list.length} names`)
  }
  // Last, the longest text still shown, whatever it is: the prompt must fit, so a reply is cut too.
  const texts = () =>
    kept.flatMap((item) => [
      { thread: item.thread, what: 'the diff of the file', item, key: 'sinceDiff' as const },
      ...('finding' in item
        ? [{ thread: item.thread, what: 'the finding', item, key: 'finding' as const }]
        : []),
      ...item.replies.map((reply) => ({
        thread: item.thread,
        what: 'a reply',
        item: reply,
        key: 'text' as const,
      })),
    ])
  const longest = () =>
    texts()
      .map((entry) => ({
        ...entry,
        length: bytes((entry.item as Record<string, unknown>)[entry.key] ?? ''),
      }))
      .filter((entry) => entry.length > 400)
      .sort((a, b) => b.length - a.length)[0]
  for (let entry = longest(); over() && entry !== undefined; entry = longest()) {
    const holder = entry.item as unknown as Record<string, string | undefined>
    const text = holder[entry.key] as string
    holder[entry.key] = `${text.slice(0, Math.floor(text.length / 2))}\n[cut]`
    cut.push(`${entry.what} of thread ${entry.thread}`)
  }
  return { candidates: kept, files: list, cut }
}

/** Keeps the other files' diffs, the changed-file list and the cut notes of a moved-head run, so a "still open" can be traced to them. */
export function saveSinceContext(runDir: string, plan: ReplyPlan): void {
  if (plan.sinceFiles === undefined) return
  const shown = {
    sinceFiles: plan.sinceFiles,
    cut: plan.sinceCut ?? [],
    threads: plan.candidates.flatMap((candidate) =>
      'sinceOtherDiffs' in candidate
        ? [{ thread: candidate.thread, sinceOtherDiffs: candidate.sinceOtherDiffs }]
        : [],
    ),
  }
  try {
    mkdirSync(runDir, { recursive: true, mode: 0o700 })
    writeFileSync(
      join(runDir, `replies-since-${plan.headSha}.json`),
      JSON.stringify(shown, null, 2) + '\n',
      { mode: 0o600 },
    )
  } catch {
    // The record is a trace only; judging goes on without it.
  }
}
