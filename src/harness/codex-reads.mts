import { readFileSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'

const SHELL_SYNTAX = /[|&;<>$`(){}[\]*?\\!~#\n\r]/u
const WORD = /\s*(?:'([^']*)'|"([^"]*)"|([^\s'"]+))(?=\s|$)/uy
const LINE_RANGE = /^([1-9]\d*)(?:,(\d+))?p$/u
const COUNT = /^\d+$/u
const NUMBERED = /^\s*\d+\t/u
/** Output at least this long may be a truncated start of the expected text; a shorter one must equal it. */
const PREFIX_MIN = 256

/** The words of a command made only of plain and quoted words; undefined when it uses any other shell syntax. */
function words(command: string): string[] | undefined {
  const text = command.trim()
  if (SHELL_SYNTAX.test(text)) return undefined
  const found: string[] = []
  for (let at = 0; at < text.length; at = WORD.lastIndex) {
    WORD.lastIndex = at
    const match = WORD.exec(text)
    if (match === null) return undefined
    found.push(match[1] ?? match[2] ?? (match[3] as string))
  }
  return found
}

/** The files a command names and the lines of them it prints, given all their lines in order. */
type Read = { files: string[]; view: (lines: string[]) => string[]; numbered?: true }

const all = (lines: string[]) => lines

/**
 * The one read a command is, when it is exactly `cat FILE...`, `sed -n 'A,Bp' FILE`,
 * `nl -ba FILE`, `head -N FILE` or `tail -N FILE` (also `-n N`). A pipe, chain, redirect, glob,
 * variable or any other command is none, and neither is a search.
 */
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
): { absolute: string; name: string } | undefined {
  const absolute = resolve(cwd, file)
  const inside = (dir: string) => {
    const path = relative(dir, absolute)
    return path !== '' && !path.startsWith('..') && !isAbsolute(path)
  }
  if (inside(cwd)) return { absolute, name: relative(cwd, absolute) }
  return addDirs.some(inside) ? { absolute, name: absolute } : undefined
}

const linesOf = (text: string): string[] => text.replace(/\n$/u, '').split('\n')

function content(path: string): string[] | undefined {
  try {
    return linesOf(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
}

/** Whether the printed output is the expected text, or the start of it once it is long enough to have been cut. */
function agrees(printed: string, expected: string): boolean {
  const shown = printed.trimEnd()
  const want = expected.trimEnd()
  if (shown === '') return false
  return shown === want || (shown.length >= PREFIX_MIN && want.startsWith(shown))
}

/**
 * The files a command read, as `codexTools` records them. Codex events carry no working
 * directory, so a relative path alone could name the wrong file; a read counts only when `output`,
 * what the command printed, agrees with the file or files at the paths resolved from `cwd` (the
 * checkout). Such a file in the checkout is named relative to it, one in `addDirs` by its absolute
 * path. A path outside both, an unreadable file or an output that does not agree counts nothing.
 */
export function readPaths(
  command: string,
  output: string,
  where: { cwd: string; addDirs: readonly string[] },
): string[] {
  const read = parse(command)
  if (read === undefined) return []
  const paths = read.files.map((file) => placed(file, where.cwd, where.addDirs))
  const texts = paths.map((path) => (path === undefined ? undefined : content(path.absolute)))
  if (texts.some((text) => text === undefined)) return []
  const expected = read.view(texts.flatMap((text) => text as string[])).join('\n')
  const printed = linesOf(output)
    .map((line) => (read.numbered ? line.replace(NUMBERED, '') : line))
    .join('\n')
  if (!agrees(printed, expected)) return []
  return paths.map((path) => (path as { name: string }).name)
}
