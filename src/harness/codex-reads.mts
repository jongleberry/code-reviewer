import { isAbsolute, relative, resolve } from 'node:path'

const SHELL_SYNTAX = /[|&;<>$`(){}*?\\!~#\n\r]/u
const WORD = /\s*(?:'([^']*)'|"([^"]*)"|([^\s'"]+))(?=\s|$)/uy
const LINE_RANGE = /^\d+(,\d+)?p$/u
const COUNT = /^\d+$/u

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

/**
 * The files one command unambiguously reads: `cat FILE...`, `sed -n 'A,Bp' FILE`, `nl -ba FILE`,
 * `head -N FILE` and `tail -N FILE` (also `-n N`). A pipe, chain, redirect, glob, variable or any
 * other command reads nothing here, and neither does a search.
 */
function readFiles(command: string): string[] {
  const all = words(command) ?? []
  const word = (at: number) => all[at] ?? ''
  const files = (from: number) => {
    const list = all.slice(from)
    return list.length > 0 && list.every((arg) => !arg.startsWith('-')) ? list : []
  }
  switch (word(0)) {
    case 'cat':
      return files(1)
    case 'sed':
      return word(1) === '-n' && LINE_RANGE.test(word(2)) && all.length === 4 ? files(3) : []
    case 'nl':
      return word(1) === '-ba' ? files(2) : []
    case 'head':
    case 'tail':
      if (word(1) === '-n') return COUNT.test(word(2)) ? files(3) : []
      return /^-\d+$/u.test(word(1)) ? files(2) : []
    default:
      return []
  }
}

/** `file` as the checkout names it, or absolute inside `addDirs` (the run directory); undefined elsewhere. */
function placed(file: string, cwd: string, addDirs: readonly string[]): string | undefined {
  const absolute = resolve(cwd, file)
  const inside = (dir: string) => {
    const path = relative(dir, absolute)
    return path !== '' && !path.startsWith('..') && !isAbsolute(path)
  }
  if (inside(cwd)) return relative(cwd, absolute)
  return addDirs.some(inside) ? absolute : undefined
}

/**
 * The files a command read, as `codexTools` records them: those `readFiles` finds, each in the
 * checkout (`cwd`) named relative to it or in `addDirs` named by its absolute path, others left out.
 */
export function readPaths(
  command: string,
  where: { cwd: string; addDirs: readonly string[] },
): string[] {
  return readFiles(command).flatMap((file) => placed(file, where.cwd, where.addDirs) ?? [])
}
