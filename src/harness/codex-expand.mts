import { opendirSync } from 'node:fs'
import { matchesGlob, resolve } from 'node:path'

import { expand } from 'brace-expansion'

export type Word = { text: string; quoted: boolean }

/** The most words one command may expand to, and the most entries listed to match one pattern. */
const MAX_WORDS = 500
const MAX_ENTRIES = 5000
/** The names in `directory` that `pattern` matches; undefined when it cannot be listed whole. */
function matching(directory: string, pattern: string): string[] | undefined {
  try {
    const open = opendirSync(directory)
    try {
      const names: string[] = []
      for (let seen = 0, entry = open.readSync(); entry; seen++, entry = open.readSync()) {
        if (seen === MAX_ENTRIES) return undefined
        // As in bash, `*` matches no hidden file.
        if (matchesGlob(entry.name, pattern)) names.push(entry.name)
      }
      return names
    } finally {
      open.closeSync()
    }
  } catch {
    return undefined
  }
}

/**
 * The files a `*` pattern names. Only the last segment may hold one. A pattern that matches nothing
 * stays literal in bash and the command fails on it, so it gives nothing here. Names sort by code
 * unit: a shell whose locale sorts them otherwise printed something else, which earns no credit.
 */
function globbed(word: string, cwd: string): string[] | undefined {
  if (!/[*?[]/u.test(word)) return [word]
  const start = word.lastIndexOf('/') + 1
  const directory = word.slice(0, start)
  const pattern = word.slice(start)
  if (/[*?[]/u.test(directory) || /[?[]|\*\*/u.test(pattern)) return undefined
  const names = matching(resolve(cwd, directory || '.'), pattern)
  return names?.length ? names.sort().map((name) => directory + name) : undefined
}

/** The words bash runs the command with; undefined when that is not certain. Quoted words are literal. */
export function expanded(list: readonly Word[], cwd: string, bash: boolean): string[] | undefined {
  const found: string[] = []
  for (const { text, quoted } of list) {
    if (quoted || !/[*?[{}]/u.test(text)) {
      found.push(text)
      continue
    }
    if (!bash) return undefined
    // Braces expand first, in the order written; each word they give is then matched on its own.
    for (const word of expand(text, { max: MAX_WORDS + 1 })) {
      const files = globbed(word, cwd)
      if (files === undefined) return undefined
      found.push(...files)
      if (found.length > MAX_WORDS) return undefined
    }
  }
  return found
}
