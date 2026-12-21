/**
 * The run directory in front of a linked repository's exported code. `rules/INDEX.md` names that code
 * by absolute path, so a model can quote it; a posted review must not carry this machine's paths.
 */
const RUN_PREFIX =
  /(?<![\w.:/~-])~?\/[^\s"'`()<>[\]{}]*?\/rules\/(?=linked\/[^/\n]+\/tree(?![\w-]))/gu

/** Every string in `value` with such a path cut back to `linked/<name>/tree/…`. */
export function shortenLinkedPaths(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(RUN_PREFIX, '')
  if (Array.isArray(value)) return value.map((item) => shortenLinkedPaths(item))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, shortenLinkedPaths(item)]),
  )
}
