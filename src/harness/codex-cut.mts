import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import type { CommandLocation } from './codex-context.mts'
import { codexResults, execResultCut, printsFiles, unwrapped } from './codex-commands.mts'
import type { Command } from './codex-commands.mts'
import { OUTPUT_BYTES } from './codex-reads.mts'

const LINE_NUMBER = /^ *\d+\t/gmu
/** Directories of the run directory that hold what the review wrote, not what a pass was given. */
const WRITTEN = new Set(['pillars', 'transcripts'])
const COMMAND_SHOWN = 120
const FILES_SHOWN = 40

type Staged = { name: string; text: Buffer }

/** A file or directory that cannot be read is left out: it cannot be what a command printed. */
function readable<T>(read: () => T[]): T[] {
  try {
    return read()
  } catch {
    return []
  }
}

/** The files under the run directory, except what the review wrote itself. */
function staged(root: string, dir = ''): Staged[] {
  return readable(() => readdirSync(join(root, dir), { withFileTypes: true })).flatMap((entry) => {
    const name = join(dir, entry.name)
    if (entry.isDirectory()) return WRITTEN.has(name) ? [] : staged(root, name)
    if (!entry.isFile()) return []
    // The last file of a concatenation may end without the newline it has on its own, or with it.
    const read = () => Buffer.from(readFileSync(join(root, name), 'utf8').trimEnd())
    return readable(() => [{ name, text: read() }]).filter(({ text }) => text.length > 0)
  })
}

type Span = { file: Staged; from: number; to: number }

/** Whether `spans` hold everything in `text` from `from` to `to`, whitespace aside. */
function covers(text: Buffer, spans: readonly Span[], from: number, to: number): boolean {
  let at = from
  for (const span of spans.toSorted((left, right) => left.from - right.from)) {
    if (text.toString('utf8', at, Math.min(span.from, to)).trim() !== '') return false
    at = Math.max(at, span.to)
  }
  return text.toString('utf8', at, to).trim() === ''
}

/** Whether `inner` is a shorter match within `outer`. */
const within = (inner: Span, outer: Span): boolean =>
  inner.from >= outer.from && inner.to <= outer.to && inner.to - inner.from < outer.to - outer.from

/**
 * The staged files printed whole that reach into the middle of `output`, which is the part Codex
 * drops: it keeps the first and last half of what one result holds. A file made of other matches,
 * such as the whole diff over per-file patches, is left out for them. Any other match inside a
 * file's is left out, as a short file's text turns up in longer ones. `all` says whether the files
 * account for the whole middle, so that printing them again brings back what was lost.
 */
function lostFiles(output: string, files: readonly Staged[]): { lost: Staged[]; all: boolean } {
  const text = Buffer.from(output.replace(LINE_NUMBER, ''))
  // Line numbers are stripped from anywhere, so the middle is widened by all that went.
  const removed = Buffer.byteLength(output) - text.length
  const start = Math.max(0, OUTPUT_BYTES / 2 - removed)
  const end = Math.min(text.length, text.length - OUTPUT_BYTES / 2 + removed)
  const found: Span[] = files.flatMap((file) => {
    const from = text.indexOf(file.text)
    return from === -1 ? [] : [{ file, from, to: from + file.text.length }]
  })
  const whole = found.filter((span) => {
    const parts = found.filter((other) => within(other, span))
    return !covers(text, parts, span.from, span.to)
  })
  const spans = whole.filter(
    (span) => span.to > start && span.from < end && !whole.some((other) => within(span, other)),
  )
  return { lost: spans.map((span) => span.file), all: covers(text, spans, start, end) }
}

const linesOf = (text: string): string[] => text.replace(/\n$/u, '').split('\n')

/** Whether the results after a cut one printed every line of `file`, whole or in pieces. */
function readLater(file: Staged, later: readonly (readonly Command[])[]): boolean {
  const printed = new Map<string, number>()
  for (const result of later) {
    if (result.reduce((sum, { output }) => sum + Buffer.byteLength(output), 0) > OUTPUT_BYTES)
      continue
    for (const { command, output } of result) {
      if (!printsFiles(unwrapped(command))) continue
      for (const line of linesOf(output.replace(LINE_NUMBER, '')))
        printed.set(line, (printed.get(line) ?? 0) + 1)
    }
  }
  // Lines are matched by their text, not their place, and a repeated line must be printed as often.
  return linesOf(file.text.toString('utf8')).every((line) => {
    const left = printed.get(line) ?? 0
    printed.set(line, left - 1)
    return left > 0
  })
}

function describe(result: readonly Command[], files: readonly Staged[], run: string): string {
  const bytes = result.reduce((sum, { output }) => sum + Buffer.byteLength(output), 0)
  const commands = result.map(({ command }) =>
    unwrapped(command)
      .replaceAll(`${run}/`, '')
      .replaceAll(`"${run}"/`, '')
      .replaceAll(/\s+/gu, ' ')
      .slice(0, COMMAND_SHOWN),
  )
  // One command over the limit was cut. A script need not return all that its commands printed,
  // so several that are only over it together may not have been.
  const one = commands.length === 1
  const what = one
    ? `\`${commands[0]}\` was cut: it printed`
    : `one call of ${commands.length} commands (\`${commands.join('`, `')}\`) may have been cut: they printed`
  const names = files.slice(0, FILES_SHOWN).map(({ name }) => name)
  const more = files.length > FILES_SHOWN ? ` and ${files.length - FILES_SHOWN} more` : ''
  const lost =
    names.length === 0
      ? 'the lost files cannot be told from the output'
      : `${one ? 'lost' : 'may be lost'}: ${names.join(', ')}${more}`
  return `${what} ${bytes} bytes where one result holds ${OUTPUT_BYTES}; ${lost}`
}

/**
 * One line for each result of a run that was, or may have been, cut and held review input: more output than
 * one result holds, from one command or from the commands of one `functions.exec` call. A result
 * whose lost part is all staged files that the run printed again afterwards is left out. Events log what commands printed,
 * not what the model got, so the files are those in the middle of the output, not a certainty.
 */
export function cutInput(
  events: Iterable<Record<string, unknown>>,
  where: CommandLocation,
): string[] {
  const results = [...codexResults(events)].map(({ commands }) => commands)
  const run = where.addDirs[0]
  if (run === undefined) return []
  const root = resolve(run)
  let files: Staged[] | undefined
  return results.flatMap((result, index) => {
    if (!execResultCut(result, where)) return []
    files ??= staged(root)
    const output = result.map((command) => command.output).join('\n')
    const { lost, all } = lostFiles(output, files)
    const later = results.slice(index + 1)
    if (all && lost.every((file) => readLater(file, later))) return []
    return [describe(result, lost, root)]
  })
}
