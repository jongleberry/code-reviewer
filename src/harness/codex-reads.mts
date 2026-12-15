import { globSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

const SHELL_SYNTAX = /[|&;<>$`(){}\\!~#\n\r]/u
const GLOB = /[[\]*?]/u
const WORD = /\s*(?:'([^']*)'|"([^"]*)"|([^\s'"]+))/uy
const LINE_RANGE = /^([1-9]\d*)(?:,(\d+))?p$/u
const COUNT = /^\d+$/u
const NUMBERED = /^\s*\d+\t/u
/** Output at least this long may be a truncated start of the expected text; a shorter one must equal it. */
const PREFIX_MIN = 256
/** A file larger than this is not read (1 MiB, far above any output Codex keeps), so a huge file cannot stall the reviewer. */
const MAX_BYTES = 1024 * 1024

/** The words of a command made only of plain and quoted words; undefined when it uses any other shell syntax. */
function words(command: string, allowGlob = false): string[] | undefined {
  const text = command.trim()
  if (SHELL_SYNTAX.test(text) || (!allowGlob && GLOB.test(text))) return undefined
  const found: string[] = []
  for (let at = 0; at < text.length; at = WORD.lastIndex) {
    WORD.lastIndex = at
    const match = WORD.exec(text)
    if (match === null) return undefined
    const part = match[1] ?? match[2] ?? (match[3] as string)
    if (match[3] === undefined && GLOB.test(part)) return undefined
    if (at === 0 || /^\s/u.test(match[0])) found.push(part)
    else if (allowGlob) found[found.length - 1] += part
    else return undefined
  }
  return found
}

/** Estimate full-file reads only. Glob matches never count as proof of reading a file. */
function largeRunRead(command: string, cwd: string, run: string, limit: number): boolean {
  const [program, ...args] = words(command, true) ?? []
  if (program !== 'cat' && program !== 'nl') return false
  let bytes = 0
  for (const arg of args) {
    if (arg.startsWith('-')) continue
    const pattern = relative(run, resolve(cwd, arg))
    if (pattern.startsWith('..') || !pattern) continue
    try {
      for (const file of GLOB.test(pattern) ? globSync(pattern, { cwd: run }) : [pattern]) {
        const path = join(run, file)
        if (!directDirectory(dirname(path), run)) continue
        const info = lstatSync(path)
        if (info.isFile()) bytes += info.size
        if (bytes > limit) return true
      }
    } catch {
      // The run may have been cleaned up since the command finished.
      continue
    }
  }
  return false
}

/** The files a command names and the lines of them it prints, given all their lines in order. */
type Read = { files: string[]; view: (lines: string[]) => string[]; numbered?: true }

const all = (lines: string[]) => lines

/** Accept only simple file reads. Chains, pipes, redirects, globs and searches give no proof. */
function parse(command: string): Read | undefined {
  const list = words(command) ?? []
  const word = (at: number) => list[at] ?? ''
  const files = (from: number) => {
    const named = list.slice(from)
    return named.length > 0 && named.every((arg) => !arg.startsWith('-')) ? named : []
  }
  const read = (from: number, view: Read['view'], numbered?: true): Read | undefined => {
    const named = files(from)
    return named.length === 0
      ? undefined
      : { files: named, view, ...(numbered ? { numbered } : {}) }
  }
  switch (word(0)) {
    case 'cat':
      return read(1, all)
    case 'nl':
      return word(1) === '-ba' ? read(2, all, true) : undefined
    case 'sed': {
      const range = LINE_RANGE.exec(word(2))
      if (word(1) !== '-n' || range === null || list.length !== 4) return undefined
      const from = Number(range[1])
      return read(3, (lines) => lines.slice(from - 1, Number(range[2] ?? from)))
    }
    case 'head':
    case 'tail': {
      const long = word(1) === '-n'
      const count = long ? word(2) : word(1).slice(1)
      if (!COUNT.test(count) || !(long || word(1).startsWith('-'))) return undefined
      const n = Number(count)
      const view =
        word(0) === 'head'
          ? (lines: string[]) => lines.slice(0, n)
          : (lines: string[]) => lines.slice(Math.max(lines.length - n, 0))
      return read(long ? 3 : 2, view)
    }
    default:
      return undefined
  }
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

/** Read only regular files up to MAX_BYTES with no symlinks below the root. */
function content(path: string, root: string): string[] | undefined {
  try {
    const info = lstatSync(path)
    if (!info.isFile() || info.size > MAX_BYTES) return undefined
    if (!directDirectory(dirname(path), root)) return undefined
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
): { paths: string[]; truncated: boolean } | undefined {
  const read = parse(command)
  if (read === undefined) return undefined
  const paths = read.files.map((file) => placed(file, where.cwd, where.addDirs))
  const texts = paths.map((path) =>
    path === undefined ? undefined : content(path.absolute, path.root),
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
// Events omit max_output_tokens. Use the measured default even when we request more.
export const MODEL_OUTPUT_BYTES = 40_000
export const CUT_MARKER = /…\d+ tokens truncated…/u

/** An uncertain read can warrant a warning even when it cannot count toward coverage. */
export function reviewInputCut(
  command: string,
  marker: boolean,
  bytes: number,
  truncated: boolean | undefined,
  where: { cwd: string; addDirs: readonly string[] },
): boolean {
  const run = where.addDirs[0]
  const rules = run === undefined ? undefined : resolve(run, 'rules') + '/'
  const input =
    REVIEW_INPUT.test(command) ||
    (rules !== undefined &&
      command.split(/[\s'";&|]+/u).some((word) => resolve(where.cwd, word).startsWith(rules)))
  return (
    (input && (bytes > MODEL_OUTPUT_BYTES || (truncated ?? marker))) ||
    (run !== undefined && largeRunRead(command, where.cwd, run, MODEL_OUTPUT_BYTES))
  )
}
