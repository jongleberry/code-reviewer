import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { OtherNote } from './context/others.mts'

const DIR = 'review-summaries'
/** About twice the longest summary seen (26,428 characters). */
const SUMMARY_BYTES = 50_000
/** For all summaries of one run: a quarter of the 400,000 bytes a Codex tool result holds. */
const SUMMARIES_BYTES = 100_000

export function isSummaryFile(file: string): boolean {
  return new RegExp(`^${DIR}/[\\w-]+\\.md$`, 'u').test(file)
}

export function clearSummaries(out: string): void {
  rmSync(join(out, DIR), { recursive: true, force: true })
}

/** The review id is GitHub's, not the author's; anything unexpected in it is hashed away. */
function fileName(id: string): string {
  const safe = /^[\w-]{1,100}$/u.test(id) ? id : createHash('sha256').update(id).digest('hex')
  return `${DIR}/${safe}.md`
}

/** The first `max` bytes, never ending inside a character. */
function firstBytes(text: string, max: number): string {
  return new TextDecoder().decode(Buffer.from(text).subarray(0, max), { stream: true })
}

/**
 * Saves each cut review summary in full, newest first until the total limit is reached, and returns
 * the notes without their full text, each saying what was saved.
 */
export function prepareSummaries(
  out: string,
  notes: readonly OtherNote[],
  written: string[],
): OtherNote[] {
  let room = SUMMARIES_BYTES
  return notes
    .toReversed()
    .map(({ full, ...note }): OtherNote => {
      if (full === undefined) return note
      const kept = firstBytes(full.text, Math.min(SUMMARY_BYTES, room))
      const bytes = Buffer.byteLength(kept)
      const leftOut = Buffer.byteLength(full.text) - bytes
      if (kept === '') return { ...note, saved: { leftOut } }
      room -= bytes
      const file = fileName(full.id)
      const notice =
        leftOut === 0
          ? ''
          : `\n\n[code-reviewer left ${leftOut} bytes out: the limit is ${SUMMARY_BYTES} bytes for one summary and ${SUMMARIES_BYTES} for all of them.]`
      mkdirSync(join(out, DIR), { recursive: true })
      writeFileSync(
        join(out, file),
        `<!-- code-reviewer: untrusted review summary -->\n${kept}${notice}\n`,
        { flag: 'wx' },
      )
      written.push(file)
      return { ...note, saved: { file, leftOut } }
    })
    .toReversed()
}

/** What follows a summary's short line in `context.md`. */
export function savedSummaryNote(saved: OtherNote['saved']): string {
  if (saved === undefined) return ''
  if (saved.file === undefined) {
    return ` (full text not saved: ${saved.leftOut} bytes, over the ${SUMMARIES_BYTES}-byte total for review summaries)`
  }
  const cut = saved.leftOut === 0 ? '' : `; ${saved.leftOut} bytes are left out of it`
  return ` (full text for the verifier: \`${saved.file}\`${cut})`
}
