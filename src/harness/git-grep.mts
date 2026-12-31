// This file also runs inside the standalone Git read wrapper, beside git-read.mts.
import type { SpawnSyncReturns } from 'node:child_process'

/** Read-only `git grep` switches. Nothing here runs a program, reads another file, or writes. */
const grepLetters = [
  'n',
  'i',
  'h',
  'H',
  'F',
  'E',
  'G',
  'P',
  'w',
  'v',
  'c',
  'I',
  'x',
  'o',
  'q',
  'a',
  'L',
  'l',
]
const grepLong = [
  '--line-number',
  '--ignore-case',
  '--fixed-strings',
  '--extended-regexp',
  '--basic-regexp',
  '--perl-regexp',
  '--word-regexp',
  '--invert-match',
  '--count',
  '--files-with-matches',
  '--files-without-match',
  '--only-matching',
  '--quiet',
  '--text',
  '--no-color',
  '--heading',
  '--break',
  '--full-name',
  '--column',
]
const grepOptionHelp =
  'Allowed grep options: single letters ' +
  grepLetters.map((letter) => '-' + letter).join(' ') +
  ' (combinable, like -nE), -A/-B/-C <n>, -<n>, -e <pattern> (repeatable), ' +
  grepLong.join(' ') +
  '. Put paths after --, and exclude with ":!path".'

/** Take one grep option (and its value) off `args`. Returns the argv it stands for. */
export function grepOption(option: string, args: string[]): string[] {
  if (grepLong.includes(option)) return [option]
  if (
    /^-[a-zA-Z]+$/u.test(option) &&
    option
      .slice(1)
      .split('')
      .every((c) => grepLetters.includes(c))
  )
    return [option]
  if (/^-(?:[ABC]\d{1,3}|\d{1,3})$/u.test(option)) return [option]
  if (/^-[ABC]$/u.test(option) && /^\d{1,3}$/u.test(args[0] ?? '')) return [option, args.shift()!]
  if (option === '-e') {
    const pattern = args.shift()
    if (pattern === undefined || /[\r\n]/u.test(pattern)) throw new Error('Expected grep pattern')
    return ['-e', pattern]
  }
  throw new Error('Unsupported Git option ' + option + '. ' + grepOptionHelp)
}

/** What one search prints at most: a quarter of a Codex result, so other reads fit beside it. */
export const GREP_BYTES = 100_000
/** What the per-file counts of a larger search print at most. */
const COUNT_BYTES = 20_000
const COUNT_BUFFER = 64 * 1024 * 1024
/** The exit status of a search over `GREP_BYTES`. `git grep` itself exits 0, 1, 128 or 129. */
export const GREP_TOO_LARGE = 3

/** The options that decide what matches. The rest only shape the output. */
const matchLetters = new Set(['i', 'F', 'E', 'G', 'P', 'w', 'v', 'x', 'a', 'I'])
const matchLong = new Set([
  '--ignore-case',
  '--fixed-strings',
  '--extended-regexp',
  '--basic-regexp',
  '--perl-regexp',
  '--word-regexp',
  '--invert-match',
  '--text',
  '--full-name',
])

/** The same search as a count per file, from an argv `readArguments` built. */
export function countArguments([command = '', ...args]: readonly string[]): string[] {
  const kept = [command, '-c']
  let at = 0
  for (; at < args.length && args[at]!.startsWith('-') && args[at] !== '--'; at += 1) {
    const option = args[at]!
    if (option === '-e') kept.push(option, args[++at]!)
    else if (/^-[ABC]$/u.test(option)) at += 1
    else if (matchLong.has(option)) kept.push(option)
    else if (/^-[a-zA-Z]+$/u.test(option)) {
      const letters = option
        .slice(1)
        .split('')
        .filter((letter) => matchLetters.has(letter))
      if (letters.length) kept.push('-' + letters.join(''))
    }
  }
  return [...kept, ...args.slice(at)]
}

/** The files with the most matches first, as many as fit in `COUNT_BYTES`. */
function countRows(output: string): string[] {
  const rows = output
    .split('\n')
    .filter(Boolean)
    .sort(
      (a, b) => Number(b.slice(b.lastIndexOf(':') + 1)) - Number(a.slice(a.lastIndexOf(':') + 1)),
    )
  let used = 0
  const over = rows.findIndex((row) => (used += Buffer.byteLength(row) + 1) > COUNT_BYTES)
  if (over < 0) return rows
  return [...rows.slice(0, over), `(${rows.length - over} more files not listed)`]
}

type Run = (args: readonly string[], maxBuffer: number) => SpawnSyncReturns<Buffer>

const overflowed = ({ error }: SpawnSyncReturns<Buffer>) =>
  (error as NodeJS.ErrnoException | undefined)?.code === 'ENOBUFS'

/**
 * Run a search and print its matches, or, when they are over `GREP_BYTES`, the match count of each
 * file and a request to narrow the search.
 */
export function boundedGrep(
  args: readonly string[],
  run: Run,
): { status: number | null; error?: Error } {
  const result = run(args, GREP_BYTES)
  if (!overflowed(result)) {
    if (!result.error) process.stdout.write(result.stdout)
    return result
  }
  // `-L` lists the files without a match, which a count of matches would not describe.
  const withoutMatch = args.some(
    (arg) => arg === '--files-without-match' || /^-[a-zA-Z]*L[a-zA-Z]*$/u.test(arg),
  )
  const counted = withoutMatch ? undefined : run(countArguments(args), COUNT_BUFFER)
  const rows = counted && !counted.error ? countRows(counted.stdout.toString('utf8')) : []
  process.stdout.write(
    [
      `Search output is over ${GREP_BYTES} bytes and was not printed. Narrow the search: name a directory or file after --, or use a more specific pattern.`,
      ...(rows.length ? ['Matching lines per file:', ...rows] : []),
      '',
    ].join('\n'),
  )
  return { status: GREP_TOO_LARGE }
}
