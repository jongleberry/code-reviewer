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
    return readable(() => [{ name, text: readFileSync(join(root, name)) }]).filter(
      ({ text }) => text.length > 0,
    )
  })
}

/**
 * The staged files printed whole that reach into the middle of `output`, which is the part Codex
 * drops: it keeps the first and last half of what one result holds. A file that holds other matches,
 * such as the whole diff over its per-file patches, is left out for them.
 */
function lostFiles(output: string, files: readonly Staged[]): Staged[] {
  const text = Buffer.from(output.replace(LINE_NUMBER, ''))
  const half = Math.floor((OUTPUT_BYTES / 2) * (text.length / Buffer.byteLength(output)))
  const found = files.flatMap((file) => {
    const from = text.indexOf(file.text)
    return from === -1 ? [] : [{ file, from, to: from + file.text.length }]
  })
  return found
    .filter((span) => span.to > half && span.from < text.length - half)
    .filter(
      (span) =>
        !found.some(
          (other) =>
            other !== span &&
            other.from >= span.from &&
            other.to <= span.to &&
            other.to - other.from < span.to - span.from,
        ),
    )
    .map((span) => span.file)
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
  // A line the file repeats must be printed as often, so a short read does not stand for the whole.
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
 * whose lost files the run printed again afterwards is left out. Events log what commands printed,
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
    const lost = lostFiles(output, files)
    const later = results.slice(index + 1)
    if (lost.length > 0 && lost.every((file) => readLater(file, later))) return []
    return [describe(result, lost, root)]
  })
}
