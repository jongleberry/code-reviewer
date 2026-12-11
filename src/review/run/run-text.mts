import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The file beside `_contract.md` that holds the fixed sentences of a pillar run's prompt. */
export const RUN_TEXT_FILE = '_run.md'

/** Each entry of `_run.md` and the placeholders the code fills in it. */
const ENTRIES = {
  'skill-instruction': ['skills'],
  context: ['contextFile', 'excerpts'],
  'excerpts-alongside': [],
  'excerpts-replace-pointer': [],
  'excerpts-replace': ['contextFile'],
} as const satisfies Record<string, readonly string[]>

export type RunTextKey = keyof typeof ENTRIES

/** The entries of one `_run.md`, with the path it was read from for error messages. */
export type RunText = { file: string; entries: Record<RunTextKey, string> }

const MARKER = /^<!-- text: ([a-z-]+) -->$/gmu
const PLACEHOLDER = /\{\{([A-Za-z]+)\}\}/gu

/**
 * Splits `_run.md` into its entries. A missing entry, an unknown one, or an entry without a
 * placeholder the code fills is a configuration problem, so it throws naming the file and entry.
 */
export function parseRunText(text: string, file: string): RunText {
  const marks = [...text.matchAll(MARKER)]
  const entries: Partial<Record<RunTextKey, string>> = {}
  marks.forEach((mark, index) => {
    const name = mark[1] as string
    if (!(name in ENTRIES)) throw new Error(`${file}: unknown entry "${name}"`)
    const start = (mark.index as number) + mark[0].length
    const end = marks[index + 1]?.index ?? text.length
    entries[name as RunTextKey] = text.slice(start, end).trim()
  })
  for (const [name, placeholders] of Object.entries(ENTRIES) as [RunTextKey, readonly string[]][]) {
    const entry = entries[name]
    if (entry === undefined) throw new Error(`${file}: missing entry "${name}"`)
    for (const placeholder of placeholders) {
      if (!entry.includes(`{{${placeholder}}}`)) {
        throw new Error(`${file}: entry "${name}" has no {{${placeholder}}}`)
      }
    }
    for (const [whole, used] of entry.matchAll(PLACEHOLDER)) {
      if (!placeholders.includes(used as string)) {
        throw new Error(`${file}: entry "${name}" has ${whole}, which the code does not fill`)
      }
    }
  }
  return { file, entries: entries as Record<RunTextKey, string> }
}

/** Reads and parses `_run.md` in a pillars directory. */
export function readRunText(dir: string): RunText {
  const file = join(dir, RUN_TEXT_FILE)
  return parseRunText(readFileSync(file, 'utf8'), file)
}

/** One entry with each of its placeholders replaced by the value the caller gives. */
export function fillRunText(
  text: RunText,
  name: RunTextKey,
  values: Readonly<Record<string, string>> = {},
): string {
  return text.entries[name].replaceAll(PLACEHOLDER, (whole, key: string) => {
    const value = values[key]
    if (value === undefined) throw new Error(`${text.file}: entry "${name}" uses ${whole}`)
    return value
  })
}
