// This file also runs inside the standalone Git read wrapper, beside git-read.mts.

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
