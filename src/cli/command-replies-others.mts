import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { ReplyCandidate } from '../review/replies/candidates.mts'
import type { ReplyPlan } from '../review/replies/select.mts'

/** The most changed file names one candidate carries. */
export const SINCE_FILES_MAX = 200
/** The most of the other files' diffs one candidate carries, in all. */
export const SINCE_OTHER_CHARS = 8000

type Git = (args: string[]) => Promise<string>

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

const names = (text: string, path: string) =>
  text.includes(path) || text.includes(path.slice(path.lastIndexOf('/') + 1))

/**
 * The other changed files a finding or its replies name, with their diffs cut to fit one total
 * cap. A finding is often anchored on a test while its fix belongs in the code under test.
 */
export async function otherDiffs(
  git: Git,
  tree: string,
  range: { reviewed: string; head: string },
  candidate: Pick<ReplyCandidate, 'path' | 'finding' | 'replies'>,
  changed: readonly string[],
): Promise<Array<{ path: string; diff: string }>> {
  const text = [candidate.finding, ...candidate.replies.map((reply) => reply.text)].join('\n')
  const picked: Array<{ path: string; diff: string }> = []
  let left = SINCE_OTHER_CHARS
  for (const path of changed) {
    if (left <= 0) break
    if (path === candidate.path || !names(text, path)) continue
    try {
      const diff = (
        await git(['-C', tree, 'diff', '--no-color', range.reviewed, range.head, '--', path])
      ).trim()
      if (diff === '') continue
      picked.push({ path, diff: diff.length > left ? `${diff.slice(0, left)}\n[cut]` : diff })
      left -= diff.length
    } catch {
      // A diff git cannot read is left out; the file list still names it.
    }
  }
  return picked
}

/** Keeps what a moved-head run showed the judging call, so a "still open" can be traced to it. */
export function saveSinceContext(runDir: string, plan: ReplyPlan): void {
  const shown = plan.candidates.flatMap((candidate) =>
    'sinceFiles' in candidate
      ? [
          {
            thread: candidate.thread,
            sinceFiles: candidate.sinceFiles,
            sinceOtherDiffs: candidate.sinceOtherDiffs,
          },
        ]
      : [],
  )
  if (shown.length === 0) return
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
