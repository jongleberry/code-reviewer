import fs, { closeSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { OUTPUT_TOKENS } from './codex-args.mts'
import { expanded, type Word } from './codex-expand.mts'
import { parseRead, type Read } from './codex-read-command.mts'

const SHELL_SYNTAX = /[|&;<>$`()\\!~#\n\r]/u
const PATTERN = /[*?[\]{},]/u
const WORD = /\s*(?:'([^']*)'|"([^"]*)"|([^\s'"]+))/uy
const NUMBERED = /^\s*\d+\t/u
/** Output at least this long may be a truncated start of the expected text; a shorter one must equal it. */
const PREFIX_MIN = 256
/** Limit verification to 1 MiB per file, including any lines skipped before an excerpt. */
const MAX_BYTES = 1024 * 1024

/** The words of a command made only of plain and quoted words; undefined when it uses any other shell syntax. */
function words(command: string): Word[] | undefined {
  const text = command.trim()
  if (SHELL_SYNTAX.test(text)) return undefined
  const found: Word[] = []
  for (let at = 0; at < text.length; at = WORD.lastIndex) {
    WORD.lastIndex = at
    const match = WORD.exec(text)
    if (match === null) return undefined
    const part = match[1] ?? match[2] ?? (match[3] as string)
    const quoted = match[3] === undefined
    const last = found.at(-1)
    if (last === undefined || /^\s/u.test(match[0])) {
      found.push({ text: part, quoted })
      continue
    }
    // Adjacent parts make one word, such as `'/run'/*.patch`. Its pattern characters must all be
    // unquoted, or which of them are active would be lost in the join.
    if ([{ text: part, quoted }, last].some((side) => side.quoted && PATTERN.test(side.text)))
      return undefined
    last.text += part
    last.quoted &&= quoted
  }
  return found
}

/** `file` resolved from `cwd`: its absolute path and the name to record, undefined outside `cwd` and `addDirs`. */
function placed(
  file: string,
  cwd: string,
  addDirs: readonly string[],
): { absolute: string; name: string; root: string } | undefined {
  const absolute = resolve(cwd, file)
  const inside = (dir: string) => {
    const path = relative(dir, absolute)
    return path !== '' && !path.startsWith('..') && !isAbsolute(path)
  }
  if (inside(cwd)) return { absolute, name: relative(cwd, absolute), root: cwd }
  const root = addDirs.find(inside)
  return root === undefined ? undefined : { absolute, name: absolute, root }
}

export function directDirectory(dir: string, root: string): boolean {
  return realpathSync(dir) === join(realpathSync(root), relative(root, dir))
}

export const STARTUP_WARNING = /^(?:Failed to create stream fd: Operation not permitted\r?\n)+/u
const linesOf = (text: string): string[] => text.replace(/\n$/u, '').split('\n')

/** Require a newline at the inner edge so a partial line cannot prove a match. */
function excerptLines(
  path: string,
  size: number,
  { end, tail }: NonNullable<Read['excerpt']>,
): string[] | undefined {
  const fd = openSync(path, 'r')
  try {
    const bytes = Buffer.alloc(MAX_BYTES)
    const offset = tail ? size - MAX_BYTES : 0
    if (fs.readSync(fd, bytes, 0, MAX_BYTES, offset) !== MAX_BYTES) return undefined
    // A final newline terminates the last line, it does not start another one.
    const last = bytes.length - 1
    const start = tail && bytes[last] === 10 ? last - 1 : last
    let remaining = end
    for (let i = tail ? start : 0; i >= 0 && i <= last; i += tail ? -1 : 1) {
      if (bytes[i] !== 10) continue
      remaining -= 1
      if (remaining === 0) {
        return linesOf(tail ? bytes.toString('utf8', i + 1) : bytes.toString('utf8', 0, i + 1))
      }
    }
    return undefined
  } finally {
    closeSync(fd)
  }
}

/** Read only regular files with no symlinks below the root. */
function content(path: string, root: string, excerpt: Read['excerpt']): string[] | undefined {
  try {
    const info = lstatSync(path)
    if (!info.isFile() || !directDirectory(dirname(path), root)) return undefined
    if (info.size > MAX_BYTES) return excerpt && excerptLines(path, info.size, excerpt)
    return linesOf(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
}

/** Codex omits cwd. Match the printed text to the resolved file before counting a read. */
export function readPaths(
  command: string,
  output: string,
  where: { cwd: string; addDirs: readonly string[] },
  bash = false,
): { paths: string[]; truncated: boolean } | undefined {
  const read = parseRead(expanded(words(command) ?? [], where.cwd, bash) ?? [])
  if (read === undefined) return undefined
  const paths = read.files.map((file) => placed(file, where.cwd, where.addDirs))
  const texts = paths.map((path) =>
    path === undefined
      ? undefined
      : content(path.absolute, path.root, read.files.length === 1 ? read.excerpt : undefined),
  )
  if (texts.some((text) => text === undefined)) return undefined
  const expected = read.view(texts.flatMap((text) => text as string[])).join('\n')
  const printed = linesOf(output)
    .map((line) => (read.numbered ? line.replace(NUMBERED, '') : line))
    .join('\n')
  const shown = (printed === expected ? printed : printed.replace(STARTUP_WARNING, '')).trimEnd()
  const want = expected.trimEnd()
  const truncated = shown !== want
  if (shown === '' || (truncated && (shown.length < PREFIX_MIN || !want.startsWith(shown))))
    return undefined
  // A clipped cat can stop before a later file. Only credit files whose text was visible.
  let offset = 0
  const visible = paths.filter((_, index) => {
    if (paths.length === 1) return true
    const text = (texts[index] as string[]).join('\n')
    const printedPart = shown.slice(offset, offset + text.length)
    offset += text.length + 1
    return printedPart.trim().length > 0
  })
  return { paths: visible.map((path) => (path as { name: string }).name), truncated }
}

const REVIEW_INPUT =
  /(?:^|[\s/'"])(?:review-context\.md\b|rule-skills\b|stack\/\d+\/|merges\/|incoming\/|range-diff\.txt\b|SKILL\.md\b|(?:diff|since)(?:\.patch\b|\/))/u
/** The prompt names a larger staged file for Codex to read, or supplies it, instead of relying on a shorter read. */
export const MODEL_OUTPUT_BYTES = 40_000
// Events log what a command printed, not what the model got, and omit the limit each call used.
// Only output past the limit we ask for was probably cut, at Codex's four bytes per token.
export const OUTPUT_BYTES = OUTPUT_TOKENS * 4
export const CUT_MARKER = /…\d+ tokens truncated…/u

/** Whether a command names a staged file or diff. */
export function readsReviewInput(
  command: string,
  where: { cwd: string; addDirs: readonly string[] },
): boolean {
  const run = where.addDirs[0]
  const staged = run === undefined ? undefined : resolve(run) + '/'
  return (
    REVIEW_INPUT.test(command) ||
    (staged !== undefined &&
      command.split(/[\s'";&|]+/u).some((word) => resolve(where.cwd, word).startsWith(staged)))
  )
}

/** An uncertain read can warrant a warning even when it cannot count toward coverage. */
export function reviewInputCut(
  command: string,
  bytes: number,
  truncated: boolean | undefined,
  where: { cwd: string; addDirs: readonly string[] },
): boolean {
  return (bytes > OUTPUT_BYTES || truncated === true) && readsReviewInput(command, where)
}
